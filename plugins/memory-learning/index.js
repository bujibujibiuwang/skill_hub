/**
 * Host half of the Memory learning bundle.
 *
 * Lists local DSH / Codex sessions, reads the selected ones, asks the configured
 * model to extract evidence-backed lessons, renders the skill's Session Learning
 * Report, and serves/saves that report through the Web server:
 *
 *   GET  /memory-learning/list?source=dsh|codex&limit=N     recent sessions
 *   POST /memory-learning/generate?source=...&ids=a,b,c     extract + render + write
 *   GET  /memory-learning/preview?path=<file>               a written report file
 *   POST /memory-learning/open?path=<file>                  hand it to the OS
 *   POST /memory-learning/save-as?path=<file>&dir=<dir>    copy it to a picked dir
 *
 * Every endpoint passes the composition's browser-trust fence before anything
 * else. `generate` is the only route that contacts a model provider; it uses
 * the profile's default agent model unless the bundle row names provider/model.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { homedir } from 'node:os'
import { listSessions, readSession } from './sources.js'
import { CATEGORY_NAMES, extractLearning } from './extract.js'
import { loadReferenceFiles } from './references.js'
import { renderReport } from './report.js'

/** The Web server serves these routes; the fence and registry gate every call. */
export const inject = ['webServer', 'workspaceRegistry', 'connection']

const ROUTE = '/memory-learning'
const GENERATE_ROUTE = `${ROUTE}/generate`
const OPEN_ROUTE = `${ROUTE}/open`
const SAVE_AS_ROUTE = `${ROUTE}/save-as`
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100
const REPORT_CSP = 'sandbox'

const CONFIG_DEFAULTS = {
  provider: '',
  model: '',
  reasoningEffort: '',
  maxInputChars: 80000,
  maxOutputTokens: 16000,
  maxMessageChars: 8000,
  timeoutMs: 240000,
  maxSessions: 6,
}

/** A session id: a DSH directory identity or a Codex rollout identity, never a path. */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{5,}$/
/** The file names this plugin writes. */
const REPORT_FILE = /^Session Learning Report(?: \d+)?\.html$/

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
    `<!doctype html><meta charset="utf-8"><title>Memory learning</title>`
    + `<p style="font:14px/1.6 system-ui;padding:24px">${escapeHtml(message)}</p>`,
    {
      status,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    },
  )
}

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function clampNumber(raw, fallback, min, max) {
  if (raw === null || raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

function normalizeConfig(config) {
  const value = config !== null && typeof config === 'object' ? config : {}
  return {
    provider: typeof value.provider === 'string' ? value.provider.trim() : CONFIG_DEFAULTS.provider,
    model: typeof value.model === 'string' ? value.model.trim() : CONFIG_DEFAULTS.model,
    reasoningEffort: typeof value.reasoningEffort === 'string' ? value.reasoningEffort.trim() : CONFIG_DEFAULTS.reasoningEffort,
    maxInputChars: clampNumber(value.maxInputChars, CONFIG_DEFAULTS.maxInputChars, 16000, 400000),
    maxOutputTokens: clampNumber(value.maxOutputTokens, CONFIG_DEFAULTS.maxOutputTokens, 512, 64000),
    maxMessageChars: clampNumber(value.maxMessageChars, CONFIG_DEFAULTS.maxMessageChars, 1000, 60000),
    timeoutMs: clampNumber(value.timeoutMs, CONFIG_DEFAULTS.timeoutMs, 30000, 900000),
    maxSessions: clampNumber(value.maxSessions, CONFIG_DEFAULTS.maxSessions, 1, 20),
  }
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
 * workspace's `memories/`, and the DSH home's `memories/`.
 */
function reportDirectories(ctx) {
  const directories = new Set()
  for (const workspace of ctx.workspaceRegistry.list()) {
    const base = realDirectory(workspace.path)
    if (base !== undefined) directories.add(join(base, 'memories'))
  }
  const home = realDirectory(dshHome()) ?? dshHome()
  directories.add(join(home, 'memories'))
  return directories
}

/** Whether `target` is the same directory as `base` or lives below it. */
function isInside(base, target) {
  const rel = relative(base, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** Registered workspace roots, resolved through symlinks. */
function workspaceRoots(ctx) {
  const roots = []
  for (const workspace of ctx.workspaceRegistry.list()) {
    const base = realDirectory(workspace.path)
    if (base !== undefined) roots.push(base)
  }
  return roots
}

/**
 * Resolve one session cwd to its project root: the longest registered
 * workspace containing it, or the cwd itself when no workspace contains it.
 * @returns the absolute root and its basename.
 */
function resolveProjectRoot(ctx, cwd) {
  if (typeof cwd !== 'string' || cwd === '') return { root: '', name: '' }
  const real = realDirectory(cwd) ?? cwd
  let best = null
  for (const root of workspaceRoots(ctx)) {
    if (!isInside(root, real)) continue
    if (best === null || root.length > best.length) best = root
  }
  const root = best ?? real
  return { root, name: basename(root) || root }
}

/**
 * Where one report is written: the selected project's `memories/` when that
 * project is a registered workspace; otherwise the DSH home's. The project is
 * an explicit user choice, so a report is never silently moved to a different
 * project's directory.
 */
function writeDirectories(ctx, projectRoot) {
  const candidates = []
  const requested = typeof projectRoot === 'string' ? realDirectory(projectRoot) : undefined
  if (requested !== undefined) {
    const directory = join(requested, 'memories')
    if (reportDirectories(ctx).has(directory)) candidates.push(directory)
  }
  candidates.push(join(realDirectory(dshHome()) ?? dshHome(), 'memories'))
  return candidates
}

/** A fresh `Session Learning Report.html` name inside one directory. */
function uniqueReportPath(directory) {
  const first = join(directory, 'Session Learning Report.html')
  if (!existsSync(first)) return first
  for (let index = 2; index < 1000; index += 1) {
    const candidate = join(directory, `Session Learning Report ${index}.html`)
    if (!existsSync(candidate)) return candidate
  }
  throw new Error('too many Session Learning Report files in this directory')
}

/** A non-overwriting target name for Save as inside one directory. */
function uniqueSaveAsPath(directory, name) {
  const match = /^(Session Learning Report)(?: \d+)?\.html$/.exec(name)
  if (match === null) return join(directory, name)
  for (let index = 2; index < 1000; index += 1) {
    const candidate = join(directory, `${match[1]} ${index}.html`)
    if (!existsSync(candidate)) return candidate
  }
  throw new Error('too many Session Learning Report files in this directory')
}

/** Write the report into the first writable candidate directory. */
function writeReport(ctx, projectRoot, html) {
  let lastError = null
  for (const directory of writeDirectories(ctx, projectRoot)) {
    try {
      mkdirSync(directory, { recursive: true })
      const out = uniqueReportPath(directory)
      writeFileSync(out, html, 'utf8')
      return out
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error('no writable directory for the report')
}

/**
 * Resolve one written report file, refusing any path outside the directories
 * this plugin writes into or a directory the user picked for Save as.
 */
function resolveReportFile(ctx, path, pickedDirectories) {
  if (typeof path !== 'string' || path === '' || !isAbsolute(path)) {
    throw new Error('report path must be absolute')
  }
  if (!REPORT_FILE.test(basename(path))) throw new Error('not a memory-learning report file')
  const directory = realDirectory(dirname(path))
  if (directory === undefined) throw new Error('report directory does not exist')
  if (!reportDirectories(ctx).has(directory) && !(pickedDirectories !== undefined && pickedDirectories.has(directory))) {
    throw new Error('report is outside the allowed directories')
  }
  const file = realDirectory(path)
  if (file === undefined || dirname(file) !== directory) throw new Error('report file does not exist')
  return file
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

function requestedSource(url) {
  return url.searchParams.get('source') === 'codex' ? 'codex' : 'dsh'
}

/** Read routes: list and preview. */
function createResource(ctx, pickedDirectories, options) {
  return async (request) => {
    const rejection = ctx.connection.requestRejection({ headers: request.headers })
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
    try {
      if (tail === '/list') {
        const limit = clampNumber(url.searchParams.get('limit'), DEFAULT_LIMIT, 1, MAX_LIMIT)
        const sessions = listSessions(source, {
          limit,
          archived: url.searchParams.get('archived') ?? 'all',
        }).map((row) => {
          const project = resolveProjectRoot(ctx, row.cwd)
          return {
            id: row.id,
            title: row.title,
            cwd: row.cwd,
            project: row.project ?? (source === 'codex' ? 'Codex' : ''),
            projectRoot: project.root,
            projectName: project.name,
            size: row.size,
            updated: row.updated,
            turns: row.turns,
            records: row.records,
            error: row.error,
            archived: row.archived === true,
            source,
          }
        })
        return jsonResponse({ ok: true, source, sessions, maxSessions: options.maxSessions })
      }
      if (tail === '/preview') {
        let file
        try {
          file = resolveReportFile(ctx, url.searchParams.get('path') ?? '', pickedDirectories)
        } catch (error) {
          return htmlError(error instanceof Error ? error.message : String(error), 404)
        }
        const headers = {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'content-security-policy': REPORT_CSP,
        }
        if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
        return new Response(readFileSync(file), { status: 200, headers })
      }
      return jsonResponse({ ok: false, error: `unknown endpoint: ${tail}` }, 404)
    } catch (error) {
      return jsonResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }, 500)
    }
  }
}

/** POST generate: fence, read the selected sessions, extract, render, write. */
function createGenerateHandler(ctx, options, state) {
  return (req, res) => {
    const rejection = ctx.connection.requestRejection(req)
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
      url = new URL(req.url ?? GENERATE_ROUTE, 'http://local')
    } catch (_error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: 'bad request url' }))
      return
    }
    const source = requestedSource(url)
    const requestedProject = url.searchParams.get('project') ?? ''
    const ids = [...new Set(String(url.searchParams.get('ids') ?? '').split(',').map((id) => id.trim()).filter(Boolean))]
    if (ids.length === 0) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, code: 'no_sessions', error: '请选择至少一个会话' }))
      return
    }
    if (ids.length > options.maxSessions) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, code: 'too_many', error: `一次最多选择 ${options.maxSessions} 个会话` }))
      return
    }
    if (ids.some((id) => !SESSION_ID.test(id))) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, code: 'invalid_ids', error: '会话 ID 不合法' }))
      return
    }
    if (state.busy) {
      res.writeHead(429, { 'content-type': 'application/json; charset=utf-8', 'retry-after': '5' })
      res.end(JSON.stringify({ ok: false, code: 'busy', error: '已有生成任务在进行，请稍候。' }))
      return
    }
    state.busy = true
    const finish = (status, body) => {
      state.busy = false
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(JSON.stringify(body))
    }
    void (async () => {
      try {
        const sessions = ids.map((id) => readSession(source, id))
        if (sessions.every((session) => session.messages.length === 0)) {
          const error = new Error('所选会话没有可见的用户/助手消息；请选择包含对话正文的会话。')
          error.exitCode = 4
          error.code = 'no_messages'
          throw error
        }
        const projectRoot = requestedProject !== ''
          ? realDirectory(requestedProject)
          : resolveProjectRoot(ctx, sessions[0]?.cwd ?? '').root
        if (projectRoot === undefined || projectRoot === '' || !existsSync(projectRoot) || !statSync(projectRoot).isDirectory()) {
          const error = new Error('所选项目无效；请重新选择学习项目。')
          error.exitCode = 4
          error.code = 'invalid_project'
          throw error
        }
        for (const session of sessions) {
          const cwd = realDirectory(session.cwd)
          if (cwd !== undefined && !isInside(projectRoot, cwd)) {
            const error = new Error('所选会话不属于该项目；请只选择该项目下的会话。')
            error.exitCode = 4
            error.code = 'project_mismatch'
            throw error
          }
        }
        const project = { root: projectRoot, name: basename(projectRoot) || projectRoot }
        const references = loadReferenceFiles(sessions, project)
        const { report, route, prompt } = await extractLearning(ctx, sessions, options, references, project)
        const html = renderReport(report)
        const path = writeReport(ctx, projectRoot, html)
        const entries = Object.fromEntries(CATEGORY_NAMES.map((name) => [name, report.categories[name].entries.length]))
        finish(200, {
          ok: true,
          path,
          report: {
            title: report.subtitle,
            sessions: sessions.length,
            messages: sessions.reduce((sum, session) => sum + session.stats.messages, 0),
            entries,
            totalEntries: Object.values(entries).reduce((sum, count) => sum + count, 0),
            updates: report.updates.length,
            model: route.model,
            source,
            projectRoot: project.root,
            projectName: project.name,
            truncatedSessions: prompt.truncatedSessions,
            partialSessions: sessions.filter((session) => session.status !== 'complete').length,
            sessionIds: sessions.map((session) => session.id),
            generatedAt: report.generated_at,
            generatedAtIso: new Date().toISOString(),
          },
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const status = typeof error?.exitCode === 'number' && error.exitCode === 2 ? 404
          : typeof error?.exitCode === 'number' && error.exitCode === 4 ? 400
            : 500
        const code = typeof error?.code === 'string' ? error.code
          : message.includes('没有可见的用户/助手消息') ? 'no_messages'
          : message.includes('没有可用的模型路由') ? 'no_route'
            : message.includes('模型调用超过') ? 'timeout'
              : message.includes('maxOutputTokens') ? 'output_limit'
                : message.includes('LLM 服务不可用') ? 'llm_unavailable'
                  : typeof error?.exitCode === 'number' && error.exitCode === 2 ? 'read_failed'
                    : 'generate_failed'
        finish(status, { ok: false, code, error: message })
      }
    })()
  }
}

/** POST open: fence, validate, hand the file to the OS, and reply. */
function createOpenHandler(ctx, pickedDirectories) {
  return (req, res) => {
    const rejection = ctx.connection.requestRejection(req)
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
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
      return
    }
    openWithSystem(file).then(() => {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(JSON.stringify({ ok: true, path: file }))
    }, (error) => {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    })
  }
}

/** POST save-as: fence, validate the report and the picked directory, copy. */
function createSaveAsHandler(ctx, pickedDirectories) {
  return (req, res) => {
    const rejection = ctx.connection.requestRejection(req)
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
      const out = uniqueSaveAsPath(directory, basename(file))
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
 * @param config - the bundle row's config.
 */
export function apply(ctx, config) {
  const options = normalizeConfig(config)
  const state = { busy: false }
  const pickedDirectories = new Set()
  const resource = createResource(ctx, pickedDirectories, options)
  const generateHandler = createGenerateHandler(ctx, options, state)
  const openHandler = createOpenHandler(ctx, pickedDirectories)
  const saveAsHandler = createSaveAsHandler(ctx, pickedDirectories)
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: ROUTE, resource }), 'memory-learning: list/preview route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: GENERATE_ROUTE, handler: generateHandler }), 'memory-learning: generate route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: OPEN_ROUTE, handler: openHandler }), 'memory-learning: open route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: SAVE_AS_ROUTE, handler: saveAsHandler }), 'memory-learning: save-as route')
}

export { normalizeConfig, resolveProjectRoot, resolveReportFile, uniqueReportPath, uniqueSaveAsPath, writeDirectories }
