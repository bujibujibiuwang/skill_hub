/**
 * Host half of the Session trace bundle.
 *
 * Renders one v4 session log into the standalone HTML report (the same report
 * the `session-trace` skill's CLI produces) and serves it to the Sidebar panel
 * over the Web server:
 *
 *   GET  /session-trace/list?limit=N&source=dsh|codex       recent sessions
 *   GET  /session-trace/report?id=<session>&source=...      a fresh render
 *   GET  /session-trace/preview?path=<file>                 a written report file
 *   POST /session-trace/save?id=<session>&source=...        write the report
 *   POST /session-trace/open?path=<file>                    hand it to the OS
 *   POST /session-trace/save-as?path=<file>&dir=<dir>      copy it to a picked dir
 *
 * `source=codex` reads Codex CLI/Desktop rollouts under $CODEX_HOME; the
 * default `dsh` reads DeepSeek Harness v4 logs under $DSH_HOME.
 *
 * Every endpoint passes the composition's browser-trust fence before anything
 * else, so a cross-site or DNS-rebound caller is refused. Nothing leaves this
 * Host: the report is built from `$DSH_HOME/sessions`, `save` writes into a
 * registered workspace's `trajectories/` directory, and `preview` serves only
 * those written report files.
 */
import { copyFileSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { homedir } from 'node:os'
import { listRecentSessions, renderSessionReport } from './trace-render.js'
import { isSessionMarked, loadHighlights, loadSessionMarks, setHighlight, setSessionMark } from './highlights.js'
import { listCodexSessions, renderCodexReport } from './codex-render.js'

/** The Web server serves these routes; the fence and registry gate every call. */
export const inject = ['webServer', 'workspaceRegistry', 'connection']

const ROUTE = '/session-trace'
const SAVE_ROUTE = `${ROUTE}/save`
const OPEN_ROUTE = `${ROUTE}/open`
const HIGHLIGHT_ROUTE = `${ROUTE}/highlight`
const MARK_SESSION_ROUTE = `${ROUTE}/mark-session`
const SAVE_AS_ROUTE = `${ROUTE}/save-as`
const DEFAULT_LIMIT = 30
const MAX_LIMIT = 100
const MIN_MAX_CHARS = 1000
const MAX_MAX_CHARS = 100000
/** `codex` when the request names Codex logs, `dsh` otherwise. */
function requestedSource(url) {
  return url.searchParams.get('source') === 'codex' ? 'codex' : 'dsh'
}

/**
 * Manual browser-trust check for DSH releases whose WebServer has no route
 * admission. Current WebServer enforces the same fence through the route's
 * `auth: 'required'` policy, and its connection service no longer exposes
 * `requestRejection`; calling it unconditionally made every route throw and
 * answer HTTP 400.
 */
function legacyTrustRejection(ctx, request) {
  const connection = ctx.connection
  if (typeof connection?.requestRejection !== 'function') return undefined
  return connection.requestRejection(request)
}

/** A session id: a directory or rollout identity, never a path. */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{5,}$/
/** The file name `save` writes. */
const REPORT_FILE = /^[A-Za-z0-9-]+-trajectory\.html$/
const REPORT_CSP = 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox'

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char])
}

/** One tiny page for failures a navigation can reach instead of raw JSON. */
function htmlError(message, status) {
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Session trace</title>`
    + `<p style="font:14px/1.6 system-ui;padding:24px">${escapeHtml(message)}</p>`,
    {
      status,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    },
  )
}

/**
 * Map a renderer failure to a response. The renderer marks resolution errors
 * with `exitCode` 2 ("no such session", "not a session log"); everything else
 * is an internal failure.
 */
function failure(error) {
  const message = error instanceof Error ? error.message : String(error)
  const status = typeof error?.exitCode === 'number' && error.exitCode === 2 ? 404 : 500
  return jsonResponse({ ok: false, error: message }, status)
}

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/**
 * Bound a query number.
 * @returns the clamped integer, or the fallback when the value is absent or not a number.
 */
function clampNumber(raw, fallback, min, max) {
  if (raw === null || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

/** Real path of a directory, or undefined when it does not exist. */
function realDirectory(path) {
  try {
    return realpathSync(path)
  } catch (_error) {
    return undefined
  }
}

/**
 * Every directory this plugin may write a report into: each registered
 * workspace's `trajectories/`, and the DSH home's `trajectories/`.
 * @returns the resolved directories.
 */
function reportDirectories(ctx) {
  const directories = new Set()
  for (const workspace of ctx.workspaceRegistry.list()) {
    const base = realDirectory(workspace.path)
    if (base !== undefined) directories.add(join(base, 'trajectories'))
  }
  const home = realDirectory(dshHome()) ?? dshHome()
  directories.add(join(home, 'trajectories'))
  return directories
}

/**
 * Resolve one written report file, refusing any path outside the directories
 * this plugin writes into.
 * @returns the resolved file path.
 */
function resolveReportFile(ctx, path, extraDirectories) {
  if (typeof path !== 'string' || path === '' || !isAbsolute(path)) {
    throw new Error('report path must be absolute')
  }
  if (!REPORT_FILE.test(basename(path))) throw new Error('not a session-trace report file')
  const directory = realDirectory(dirname(path))
  if (directory === undefined) throw new Error('report directory does not exist')
  if (!reportDirectories(ctx).has(directory) && !(extraDirectories !== undefined && extraDirectories.has(directory))) {
    throw new Error('report is outside the allowed directories')
  }
  const file = realDirectory(path)
  if (file === undefined || dirname(file) !== directory) throw new Error('report file does not exist')
  return file
}

/**
 * Where one report is written, in order: the session workspace's
 * `trajectories/` when that directory is a registered workspace, then the DSH
 * home's. Other workspaces never receive this session's report.
 * @returns the candidate directories.
 */
function writeDirectories(ctx, cwd) {
  const candidates = []
  if (typeof cwd === 'string' && cwd !== '') {
    const base = realDirectory(cwd)
    const directory = base === undefined ? undefined : join(base, 'trajectories')
    if (directory !== undefined && reportDirectories(ctx).has(directory)) candidates.push(directory)
  }
  candidates.push(join(realDirectory(dshHome()) ?? dshHome(), 'trajectories'))
  return candidates
}

/**
 * Write the report into the first writable candidate directory.
 * @returns the path of the written file.
 */
function writeReport(ctx, report) {
  const fileName = `${report.shortId}-trajectory.html`
  let lastError = null
  for (const directory of writeDirectories(ctx, report.cwd)) {
    try {
      mkdirSync(directory, { recursive: true })
      const out = join(directory, fileName)
      writeFileSync(out, report.html, 'utf8')
      return out
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error('no writable directory for the report')
}

/**
 * Open one validated report file with the operating system's default handler.
 * @param file - resolved report path.
 * @returns settles once the launcher process spawned.
 */
function openWithSystem(file) {
  const command = process.platform === 'darwin' ? 'open'
    : process.platform === 'win32' ? 'explorer.exe'
      : 'xdg-open'
  return new Promise((resolve, reject) => {
    const child = spawn(command, [file], { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/**
 * Answer one GET report route request, behind the trust fence.
 * @param request - the incoming request.
 * @returns the response for the report route.
 */
function createResource(ctx, pickedDirectories) {
  return async (request) => {
    const rejection = legacyTrustRejection(ctx, { headers: request.headers })
    if (rejection !== undefined) return new Response(null, { status: rejection })
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
    }

    let url
    try {
      url = new URL(request.url)
    } catch (_error) {
      return jsonResponse({ ok: false, error: 'bad request url' }, 400)
    }
    const tail = url.pathname.slice(ROUTE.length).replace(/\/+$/, '') || '/'
    const source = requestedSource(url)
    const id = url.searchParams.get('id') ?? ''
    const maxChars = clampNumber(url.searchParams.get('maxChars'), 30000, MIN_MAX_CHARS, MAX_MAX_CHARS)
    try {
      if (tail === '/list') {
        const limit = clampNumber(url.searchParams.get('limit'), DEFAULT_LIMIT, 1, MAX_LIMIT)
        const sessionMarks = loadSessionMarks()
        const sessions = (source === 'codex'
          ? listCodexSessions(limit, { archived: url.searchParams.get('archived') ?? 'all' })
          : listRecentSessions(limit)).map((row) => ({
          id: row.id,
          title: row.title,
          cwd: row.cwd,
          project: row.project ?? (source === 'codex' ? 'Codex' : ''),
          size: row.size,
          updated: row.updated,
          turns: row.turns,
          records: row.records,
          error: row.error,
          archived: row.archived === true,
          marked: sessionMarks[`${source}:${row.id}`] === true,
          source,
        }))
        return jsonResponse({ ok: true, source, sessions })
      }
      if (tail === '/highlights') {
        if (id === '') return jsonResponse({ ok: false, error: 'missing session id' }, 400)
        if (!SESSION_ID.test(id)) return jsonResponse({ ok: false, error: 'invalid session id' }, 400)
        return jsonResponse({ ok: true, keys: [...loadHighlights(source, id)] })
      }
      if (tail === '/report') {
        if (id === '') return jsonResponse({ ok: false, error: 'missing session id' }, 400)
        if (!SESSION_ID.test(id)) return jsonResponse({ ok: false, error: 'invalid session id' }, 400)
        const report = source === 'codex'
          ? renderCodexReport(id, { maxChars, highlights: loadHighlights('codex', id), sessionMarked: isSessionMarked('codex', id) })
          : renderSessionReport(id, { maxChars, highlights: loadHighlights('dsh', id), sessionMarked: isSessionMarked('dsh', id) })
        return new Response(report.html, {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': REPORT_CSP,
          },
        })
      }
      if (tail === '/preview') {
        let file
        try {
          file = resolveReportFile(ctx, url.searchParams.get('path') ?? '', pickedDirectories)
        } catch (error) {
          return htmlError(error instanceof Error ? error.message : String(error), 404)
        }
        return new Response(readFileSync(file), {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': REPORT_CSP,
          },
        })
      }
      return jsonResponse({ ok: false, error: `unknown endpoint: ${tail}` }, 404)
    } catch (error) {
      return failure(error)
    }
  }
}

/**
 * Answer the POST mark-session route: fence, validate, toggle one session mark.
 * @returns the registered raw handler.
 */
function createMarkSessionHandler(ctx) {
  return (req, res) => {
    const rejection = legacyTrustRejection(ctx, req)
    if (rejection !== undefined) {
      res.writeHead(rejection)
      res.end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' })
      res.end()
      return
    }
    let url
    try {
      url = new URL(req.url ?? MARK_SESSION_ROUTE, 'http://local')
    } catch (_error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'bad request url' }))
      return
    }
    const source = url.searchParams.get('source') === 'codex' ? 'codex' : url.searchParams.get('source') === 'dsh' ? 'dsh' : ''
    const id = url.searchParams.get('id') ?? ''
    const onParam = url.searchParams.get('on')
    const on = onParam === 'true' ? true : onParam === 'false' ? false : null
    if (source === '' || !SESSION_ID.test(id) || on === null) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'invalid mark payload' }))
      return
    }
    try {
      const marked = setSessionMark(source, id, on)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(JSON.stringify({ ok: true, marked }))
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    }
  }
}

/**
 * Answer the POST highlight route: fence, validate, toggle one turn, and reply.
 * @returns the registered raw handler.
 */
function createHighlightHandler(ctx) {
  return (req, res) => {
    const rejection = legacyTrustRejection(ctx, req)
    if (rejection !== undefined) {
      res.writeHead(rejection)
      res.end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' })
      res.end()
      return
    }
    let url
    try {
      url = new URL(req.url ?? HIGHLIGHT_ROUTE, 'http://local')
    } catch (_error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'bad request url' }))
      return
    }
    const source = url.searchParams.get('source') === 'codex' ? 'codex' : url.searchParams.get('source') === 'dsh' ? 'dsh' : ''
    const id = url.searchParams.get('id') ?? ''
    const key = url.searchParams.get('key') ?? ''
    const on = url.searchParams.get('on') === 'true'
    if (source === '' || !SESSION_ID.test(id) || !/^[0-9]+@-?[0-9]*$/.test(key)) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'invalid highlight payload' }))
      return
    }
    try {
      const keys = setHighlight(source, id, key, on)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(JSON.stringify({ ok: true, keys }))
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    }
  }
}

/**
 * Answer the POST save route: fence, validate, render, write, and reply.
 * @param ctx - Host root context.
 */
function createSaveHandler(ctx) {
  return (req, res) => {
    const rejection = legacyTrustRejection(ctx, req)
    if (rejection !== undefined) {
      res.writeHead(rejection)
      res.end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' })
      res.end()
      return
    }
    let url
    try {
      url = new URL(req.url ?? SAVE_ROUTE, 'http://local')
    } catch (_error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'bad request url' }))
      return
    }
    const source = requestedSource(url)
    const id = url.searchParams.get('id') ?? ''
    if (!SESSION_ID.test(id)) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'missing or invalid session id' }))
      return
    }
    const maxChars = clampNumber(url.searchParams.get('maxChars'), 30000, MIN_MAX_CHARS, MAX_MAX_CHARS)
    try {
      const report = source === 'codex'
        ? renderCodexReport(id, { maxChars, highlights: loadHighlights('codex', id), sessionMarked: isSessionMarked('codex', id) })
        : renderSessionReport(id, { maxChars, highlights: loadHighlights('dsh', id), sessionMarked: isSessionMarked('dsh', id) })
      const path = writeReport(ctx, report)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify({
        ok: true,
        sessionId: report.sessionId,
        title: report.title,
        path,
        stats: report.summary,
      }))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const status = typeof error?.exitCode === 'number' && error.exitCode === 2 ? 404 : 500
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: message }))
    }
  }
}

/**
 * Answer the POST open route: fence, validate, hand the file to the OS, and reply.
 * @param ctx - Host root context.
 */
function createOpenHandler(ctx, pickedDirectories) {
  return (req, res) => {
    const rejection = legacyTrustRejection(ctx, req)
    if (rejection !== undefined) {
      res.writeHead(rejection)
      res.end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' })
      res.end()
      return
    }
    let url
    try {
      url = new URL(req.url ?? OPEN_ROUTE, 'http://local')
    } catch (_error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'bad request url' }))
      return
    }
    let file
    try {
      file = resolveReportFile(ctx, url.searchParams.get('path') ?? '', pickedDirectories)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: message }))
      return
    }
    openWithSystem(file).then(() => {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(JSON.stringify({ ok: true, path: file }))
    }, (error) => {
      const message = error instanceof Error ? error.message : String(error)
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: message }))
    })
  }
}

/**
 * Answer the POST save-as route: fence, validate the report and the directory
 * the user picked in the native dialog, copy the report there, and reply.
 * @param ctx - Host root context.
 * @param pickedDirectories - directories the user picked during this plugin life.
 */
function createSaveAsHandler(ctx, pickedDirectories) {
  return (req, res) => {
    const rejection = legacyTrustRejection(ctx, req)
    if (rejection !== undefined) {
      res.writeHead(rejection)
      res.end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' })
      res.end()
      return
    }
    let url
    try {
      url = new URL(req.url ?? SAVE_AS_ROUTE, 'http://local')
    } catch (_error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'bad request url' }))
      return
    }
    let file
    try {
      file = resolveReportFile(ctx, url.searchParams.get('path') ?? '', pickedDirectories)
    } catch (error) {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
      return
    }
    const target = url.searchParams.get('dir') ?? ''
    if (!isAbsolute(target)) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'target directory must be absolute' }))
      return
    }
    let directory
    try {
      directory = realpathSync(target)
      if (!statSync(directory).isDirectory()) throw new Error('not a directory')
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'target directory is not usable: ' + (error instanceof Error ? error.message : String(error)) }))
      return
    }
    try {
      const out = join(directory, basename(file))
      if (out !== file) copyFileSync(file, out)
      pickedDirectories.add(directory)
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(JSON.stringify({ ok: true, path: out }))
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    }
  }
}

/**
 * Register the report routes for this Host's Web server.
 * @param ctx - Host root context.
 */
export function apply(ctx) {
  const pickedDirectories = new Set()
  const resource = createResource(ctx, pickedDirectories)
  const saveHandler = createSaveHandler(ctx)
  const saveAsHandler = createSaveAsHandler(ctx, pickedDirectories)
  const openHandler = createOpenHandler(ctx, pickedDirectories)
  const highlightHandler = createHighlightHandler(ctx)
  const markSessionHandler = createMarkSessionHandler(ctx)
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: ROUTE, resource, auth: 'required' }), 'session-trace: report route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: SAVE_ROUTE, handler: saveHandler, auth: 'required' }), 'session-trace: save route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: SAVE_AS_ROUTE, handler: saveAsHandler, auth: 'required' }), 'session-trace: save-as route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: OPEN_ROUTE, handler: openHandler, auth: 'required' }), 'session-trace: open route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: HIGHLIGHT_ROUTE, handler: highlightHandler, auth: 'required' }), 'session-trace: highlight route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: MARK_SESSION_ROUTE, handler: markSessionHandler, auth: 'required' }), 'session-trace: mark-session route')
}
