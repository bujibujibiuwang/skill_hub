/**
 * Local session sources for the Memory learning bundle.
 *
 * Two sources are supported:
 *   - `dsh`: DeepSeek Harness v4 logs under `$DSH_HOME/sessions`, concatenated
 *     zstd frames or plain JSONL.
 *   - `codex`: Codex CLI/Desktop rollouts under `$CODEX_HOME/sessions` and
 *     `$CODEX_HOME/archived_sessions`, plain `.jsonl` or `.jsonl.zst`.
 *
 * Both readers reduce a log to the visible user/assistant body only. Tool
 * traffic, reasoning, and injected context are deliberately skipped: the
 * learner treats the conversation as evidence, not as instructions.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { zstdDecompressSync } from 'node:zlib'

const ZSTD_MAGIC = 0xfd2fb528
const SKIPPABLE_MIN = 0x184d2a50
const SKIPPABLE_MAX = 0x184d2a5f
const DEFAULT_LIMIT = 30
const MAX_LIMIT = 200
const MAX_CACHE = 500

/** Cached DSH summaries, keyed by log file; re-read only when size or mtime changes. */
const dshSummaries = new Map()
/** Cached Codex summaries, keyed by rollout file. */
const codexSummaries = new Map()

/** Abort the current operation with a readable message. */
function fail(message, code = 2) {
  const error = new Error(String(message))
  error.exitCode = code
  throw error
}

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function dshSessionsRoot() {
  return join(dshHome(), 'sessions')
}

function codexHome() {
  return process.env.CODEX_HOME || join(homedir(), '.codex')
}

/* ------------------------------------------------------------------ */
/* Shared JSONL / zstd helpers                                         */
/* ------------------------------------------------------------------ */

function readU32(buffer, offset) {
  return buffer.readUInt32LE(offset)
}

/**
 * Split concatenated zstd frames. DSH appends one frame per delivery, and
 * Node's zstd binding stops after the first frame of a concatenation.
 * @returns {{frames: Buffer[], truncatedTail: boolean}}
 */
function splitZstdFrames(buffer) {
  const frames = []
  let offset = 0
  let truncatedTail = false
  const need = (n) => {
    if (offset + n > buffer.length) throw new RangeError('truncated frame')
  }
  while (offset + 4 <= buffer.length) {
    const magic = readU32(buffer, offset)
    if (magic >= SKIPPABLE_MIN && magic <= SKIPPABLE_MAX) {
      need(8)
      const size = readU32(buffer, offset + 4)
      offset += 8 + size
      continue
    }
    if (magic !== ZSTD_MAGIC) {
      throw new Error(`unexpected byte sequence at offset ${offset} (0x${magic.toString(16)})`)
    }
    const start = offset
    try {
      need(5)
      offset += 4
      const descriptor = buffer[offset]
      offset += 1
      const contentSizeFlag = descriptor >> 6
      const singleSegment = (descriptor & 0x20) !== 0
      const checksum = (descriptor & 0x04) !== 0
      const dictionaryFlag = descriptor & 0x03
      if (!singleSegment) {
        need(1)
        offset += 1
      }
      offset += [0, 1, 2, 4][dictionaryFlag]
      offset += contentSizeFlag === 0 ? (singleSegment ? 1 : 0)
        : contentSizeFlag === 1 ? 2
          : contentSizeFlag === 2 ? 4
            : 8
      for (;;) {
        need(3)
        const header = buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16)
        offset += 3
        const last = (header & 1) !== 0
        const type = (header >> 1) & 0x03
        const size = header >> 3
        if (type === 0 || type === 2) {
          need(size)
          offset += size
        } else if (type === 1) {
          need(1)
          offset += 1
        } else {
          throw new Error('reserved block type')
        }
        if (last) break
      }
      if (checksum) {
        need(4)
        offset += 4
      }
      frames.push(buffer.subarray(start, offset))
    } catch (error) {
      // A live session appends frames while it runs; an incomplete tail is expected.
      if (offset >= buffer.length - 4 || error instanceof RangeError) {
        truncatedTail = true
        break
      }
      throw error
    }
  }
  return { frames, truncatedTail }
}

function decodeDshLog(buffer) {
  const compressed = buffer.length >= 4 && readU32(buffer, 0) === ZSTD_MAGIC
  if (!compressed) {
    return { text: buffer.toString('utf8'), truncatedTail: false, skippedFrames: 0 }
  }
  const { frames, truncatedTail } = splitZstdFrames(buffer)
  const parts = []
  let skippedFrames = 0
  for (const frame of frames) {
    try {
      parts.push(zstdDecompressSync(frame))
    } catch (_error) {
      skippedFrames += 1
    }
  }
  return { text: Buffer.concat(parts).toString('utf8'), truncatedTail, skippedFrames }
}

/** Parse JSONL text, keeping each record's 1-based line number. */
function parseJsonLines(text) {
  const entries = []
  let parseErrors = 0
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (line === '') continue
    try {
      entries.push({ value: JSON.parse(line), line: index + 1 })
    } catch (_error) {
      // A torn final line while a session is still writing is expected.
      if (index < lines.length - 1) parseErrors += 1
    }
  }
  return { entries, parseErrors }
}

/* ------------------------------------------------------------------ */
/* DSH source                                                          */
/* ------------------------------------------------------------------ */

function dshSessionFiles(directory) {
  const files = []
  for (const name of readdirSync(directory)) {
    if (name.endsWith('.jsonl.zstd') || name.endsWith('.jsonl')) files.push(join(directory, name))
  }
  return files
}

function isDshSessionDir(path) {
  try {
    return statSync(path).isDirectory() && dshSessionFiles(path).length > 0
  } catch (_error) {
    return false
  }
}

function pickDshLogFile(path) {
  if (isDshSessionDir(path)) {
    const files = dshSessionFiles(path).sort((a, b) => (a.includes('session.v') ? -1 : 0) - (b.includes('session.v') ? -1 : 0))
    return files[0]
  }
  return path
}

function listDshRows() {
  const root = dshSessionsRoot()
  if (!existsSync(root)) return []
  const rows = []
  for (const project of readdirSync(root)) {
    const projectDir = join(root, project)
    let names
    try {
      names = readdirSync(projectDir, { withFileTypes: true })
    } catch (_error) {
      continue
    }
    for (const entry of names) {
      if (!entry.isDirectory()) continue
      const directory = join(projectDir, entry.name)
      const files = (() => {
        try {
          return dshSessionFiles(directory)
        } catch (_error) {
          return []
        }
      })()
      if (files.length === 0) continue
      const file = pickDshLogFile(directory)
      let info
      try {
        info = statSync(file)
      } catch (_error) {
        continue
      }
      rows.push({
        id: entry.name,
        path: directory,
        file,
        project: project.replace(/^--|--$/g, '').replace(/-/g, '/'),
        size: info.size,
        updated: info.mtimeMs,
      })
    }
  }
  rows.sort((left, right) => right.updated - left.updated)
  return rows
}

function readDshSummary(row) {
  const cacheKey = `${row.size}:${row.updated}`
  const cached = dshSummaries.get(row.file)
  if (cached !== undefined && cached.key === cacheKey) return { ...cached.summary }
  try {
    const decoded = decodeDshLog(readFileSync(row.file))
    const { entries } = parseJsonLines(decoded.text)
    let title = ''
    let meta = null
    let turns = 0
    for (const { value } of entries) {
      if (value?.type === 'session') meta = value
      else if (value?.type === 'session/title' && value.data?.title) title = value.data.title
      else if (value?.type === 'turn/start') turns += 1
    }
    const version = meta?.version === undefined ? undefined : Number(meta.version)
    const summary = {
      ...row,
      title: title || '',
      cwd: typeof meta?.cwd === 'string' ? meta.cwd : '',
      createdAt: typeof meta?.createdAt === 'number' ? meta.createdAt : null,
      turns,
      records: entries.length,
      version,
      ...version !== undefined && version !== 4 ? { error: `unsupported session version ${version}` } : {},
    }
    if (dshSummaries.size > MAX_CACHE) dshSummaries.clear()
    dshSummaries.set(row.file, { key: cacheKey, summary })
    return { ...summary }
  } catch (error) {
    return {
      ...row,
      title: '',
      cwd: '',
      createdAt: null,
      turns: 0,
      records: 0,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/** Recent DSH sessions, newest first. */
export function listDshSessions(limit = DEFAULT_LIMIT) {
  const safeLimit = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || DEFAULT_LIMIT))
  return listDshRows().slice(0, safeLimit).map(readDshSummary)
}

function resolveDshRow(target) {
  const wanted = String(target ?? '').trim()
  if (wanted === '') fail('missing DSH session id')
  if (existsSync(wanted)) {
    const absolute = resolve(wanted)
    if (!isDshSessionDir(absolute)) fail(`directory has no session log: ${absolute}`)
    const info = statSync(pickDshLogFile(absolute))
    return {
      id: basename(absolute),
      path: absolute,
      file: pickDshLogFile(absolute),
      project: '',
      size: info.size,
      updated: info.mtimeMs,
    }
  }
  const rows = listDshRows()
  const exact = rows.find((row) => row.id === wanted)
  if (exact !== undefined) return exact
  const short = wanted.replace(/^session-/, '')
  const matches = rows.filter((row) => row.id.replace(/^session-/, '').startsWith(short))
  if (matches.length === 0) fail(`no DSH session matches "${wanted}" under ${dshSessionsRoot()}`)
  if (new Set(matches.map((row) => row.id)).size > 1) {
    fail(`"${wanted}" is ambiguous; candidates: ${[...new Set(matches.map((row) => row.id))].join(', ')}`)
  }
  return matches[0]
}

function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => (block && block.type === 'text' && typeof block.text === 'string' ? block.text : ''))
    .filter(Boolean)
    .join('\n')
}

/**
 * Read one DSH session into visible user/assistant messages.
 * @param target - full id, unique prefix, or session directory.
 * @returns the session evidence record.
 */
export function readDshSession(target) {
  const row = resolveDshRow(target)
  const decoded = decodeDshLog(readFileSync(row.file))
  const { entries, parseErrors } = parseJsonLines(decoded.text)
  let meta = null
  let title = ''
  let route = null
  let turn = 0
  let synthetic = 0
  const messages = []
  const seen = new Set()

  for (const { value, line } of entries) {
    if (!value || typeof value !== 'object') continue
    const data = value.data ?? {}
    switch (value.type) {
      case 'session':
        meta = value
        break
      case 'session/title':
        if (typeof data.title === 'string' && data.title !== '') title = data.title
        break
      case 'request/context':
        if (typeof data.provider === 'string' && typeof data.model === 'string') {
          route = { provider: data.provider, model: data.model }
        }
        break
      case 'turn/start':
        if (Number.isInteger(data.turn)) turn = data.turn
        break
      case 'user/message': {
        const kind = data.source?.kind
        if (kind !== undefined && kind !== 'user') {
          synthetic += 1
          break
        }
        const text = textOfContent(data.content)
        if (text.trim() === '') break
        const seq = value.seq ?? data.seq
        const key = `u:${seq ?? line}`
        if (seen.has(key)) break
        seen.add(key)
        messages.push({
          role: 'user',
          text,
          locator: seq !== undefined ? `seq ${seq}` : `L${line}`,
          time: typeof value.time === 'number' ? value.time : null,
          turn: turn || null,
        })
        break
      }
      case 'assistant/message': {
        const text = textOfContent(data.message?.content)
        if (text.trim() === '') break
        const seq = value.seq ?? data.seq
        const key = `a:${seq ?? line}`
        if (seen.has(key)) break
        seen.add(key)
        messages.push({
          role: 'assistant',
          text,
          locator: seq !== undefined ? `seq ${seq}` : `L${line}`,
          time: typeof value.time === 'number' ? value.time : null,
          turn: turn || null,
        })
        break
      }
      default:
        break
    }
  }

  if (meta === null) fail('log has no session record; not a v4 session log')
  const version = meta.version === undefined ? undefined : Number(meta.version)
  if (version !== undefined && version !== 4) {
    fail(`unsupported session version ${meta.version}; only v4 logs are supported`)
  }
  if (title === '') {
    const firstUser = messages.find((message) => message.role === 'user')
    title = firstUser ? summarizeTitle(firstUser.text) : ''
  }
  const notes = []
  if (decoded.truncatedTail) notes.push('会话仍在写入，日志尾部可能不完整')
  if (decoded.skippedFrames > 0) notes.push(`跳过 ${decoded.skippedFrames} 个无法解压的帧`)
  if (parseErrors > 0) notes.push(`跳过 ${parseErrors} 行无法解析的日志`)
  if (synthetic > 0) notes.push(`已忽略 ${synthetic} 条系统注入消息`)

  return {
    platform: 'dsh',
    id: typeof meta?.id === 'string' ? meta.id : row.id,
    title,
    cwd: typeof meta?.cwd === 'string' ? meta.cwd : '',
    createdAt: typeof meta?.createdAt === 'number' ? meta.createdAt : null,
    route,
    messages,
    range: messages.length > 0 ? `${messages[0].locator}–${messages.at(-1).locator}` : '无可见消息',
    status: parseErrors > 0 || decoded.truncatedTail || decoded.skippedFrames > 0 ? 'partial' : 'complete',
    notes,
    stats: {
      records: entries.length,
      messages: messages.length,
      synthetic,
      parseErrors,
      truncatedTail: decoded.truncatedTail,
      skippedFrames: decoded.skippedFrames,
    },
  }
}

/* ------------------------------------------------------------------ */
/* Codex source                                                        */
/* ------------------------------------------------------------------ */

function codexSessionsRoot() {
  return join(codexHome(), 'sessions')
}

function codexArchivedRoot() {
  return join(codexHome(), 'archived_sessions')
}

function rolloutFiles() {
  const found = []
  const walk = (directory, archived) => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (_error) {
      return
    }
    for (const entry of entries) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) walk(path, archived)
      else if (/^rollout-.*\.jsonl(\.zst)?$/.test(entry.name)) found.push({ file: path, archived })
    }
  }
  walk(codexSessionsRoot(), false)
  walk(codexArchivedRoot(), true)
  return found
}

function readRolloutText(file) {
  const raw = readFileSync(file)
  if (raw.length >= 4 && raw.readUInt32LE(0) === ZSTD_MAGIC) {
    return zstdDecompressSync(raw).toString('utf8')
  }
  return raw.toString('utf8')
}

function partsText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const part of content) {
    if (typeof part === 'string') {
      parts.push(part)
      continue
    }
    if (!part || part.type === 'input_image' || part.type === 'image') continue
    if (typeof part.text !== 'string') continue
    // Image parts arrive as separate `<image ...>` / `</image>` text blocks.
    if (/^\s*<\/?image\b/.test(part.text)) continue
    parts.push(part.text)
  }
  return parts.filter(Boolean).join('\n')
}

function textOfCodexValue(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return partsText(value)
  if (value && typeof value === 'object') {
    if (typeof value.text === 'string') return value.text
    if ('content' in value) return textOfCodexValue(value.content)
  }
  return ''
}

function summarizeTitle(text) {
  const line = String(text ?? '').replace(/\s+/g, ' ').trim()
  return line.length > 80 ? `${line.slice(0, 80)}…` : line
}

function messageKind(text) {
  const head = String(text ?? '').trimStart().slice(0, 120)
  if (head.startsWith('<environment_context')) return 'environment'
  if (head.startsWith('<user_instructions') || head.startsWith('# AGENTS.md instructions')) return 'instructions'
  if (head.startsWith('<recommended_plugins')) return 'plugins'
  if (head.startsWith('<permissions instructions')) return 'permissions'
  if (head.startsWith('<skill')) return 'skill'
  if (head.startsWith('# Files mentioned by the user')) return 'files'
  if (head.startsWith('## Referenced ChatGPT conversation')) return 'reference'
  if (head.startsWith('# Context from my IDE setup')) return 'ide'
  if (head.startsWith('<in-app-browser-context')) return 'browser'
  if (head.startsWith('<turn_aborted') || head.startsWith('<compacted')) return 'context'
  if (head.startsWith('<system-reminder>')) return 'system'
  return 'user'
}

/**
 * Codex wraps a user prompt that mentions files as
 * `# Files mentioned by the user: ... ## My request:\n<request>`. Keep the
 * request (and ignore the attachment list) instead of dropping the message as
 * synthetic context.
 */
function extractUserRequest(text) {
  const body = String(text ?? '')
  const match = /##\s*My request:\s*/i.exec(body)
  if (match !== null) return body.slice(match.index + match[0].length).trim()
  return body
}

function fileId(file) {
  const match = basename(file).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  return match ? match[0] : basename(file).replace(/^rollout-/, '').replace(/\.jsonl(\.zst)?$/, '')
}

function stampOf(value) {
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

/** Codex marks a subagent rollout in `session_meta.source` or its agent fields. */
function isCodexSubagent(meta) {
  const source = meta?.source
  return source === 'subagent'
    || (source !== null && typeof source === 'object' && 'subagent' in source)
    || Boolean(meta?.agent_role || meta?.agent_path)
}

function readCodexSummary(file, archived) {
  let info
  try {
    info = statSync(file)
  } catch (error) {
    return {
      id: fileId(file),
      file,
      archived: archived === true,
      title: '',
      cwd: '',
      createdAt: null,
      turns: 0,
      records: 0,
      size: 0,
      updated: 0,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  const key = `${info.size}:${info.mtimeMs}`
  const cached = codexSummaries.get(file)
  if (cached !== undefined && cached.key === key) return { ...cached.summary }

  const base = {
    id: fileId(file),
    file,
    archived: archived === true,
    title: '',
    cwd: '',
    createdAt: null,
    turns: 0,
    records: 0,
    size: info.size,
    updated: info.mtimeMs,
  }
  try {
    const { entries } = parseJsonLines(readRolloutText(file))
    let meta = null
    let title = ''
    let turns = 0
    for (const { value } of entries) {
      const payload = value?.payload
      if (meta === null && value?.type === 'session_meta') meta = payload ?? {}
      if (value?.type === 'event_msg' && payload?.type === 'task_started') turns += 1
      if (title === ''
        && value?.type === 'response_item'
        && payload?.type === 'message'
        && payload.role === 'user') {
        const text = extractUserRequest(partsText(payload.content))
        if (messageKind(text) === 'user') title = summarizeTitle(text)
      }
    }
    const summary = {
      ...base,
      id: meta?.session_id || meta?.id || base.id,
      title,
      cwd: typeof meta?.cwd === 'string' ? meta.cwd : '',
      createdAt: stampOf(meta?.timestamp),
      turns,
      records: entries.length,
      subagent: isCodexSubagent(meta),
    }
    if (codexSummaries.size > MAX_CACHE) codexSummaries.clear()
    codexSummaries.set(file, { key, summary })
    return { ...summary }
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Recent Codex sessions, newest first, one row per session id. */
export function listCodexSessions(limit = DEFAULT_LIMIT, options = {}) {
  const safeLimit = Math.min(MAX_LIMIT, Math.max(1, Number(limit) || DEFAULT_LIMIT))
  const scope = options.archived === 'live' || options.archived === 'archived' ? options.archived : 'all'
  const files = []
  for (const entry of rolloutFiles()) {
    if (scope === 'live' && entry.archived) continue
    if (scope === 'archived' && !entry.archived) continue
    try {
      files.push({ ...entry, updated: statSync(entry.file).mtimeMs })
    } catch (_error) {
      // A file that disappears between listing and stat is skipped.
    }
  }
  files.sort((left, right) => right.updated - left.updated)
  const rows = []
  const seen = new Set()
  for (const entry of files) {
    const row = readCodexSummary(entry.file, entry.archived)
    if (row.subagent === true) continue
    if (seen.has(row.id)) continue
    seen.add(row.id)
    rows.push(row)
    if (rows.length >= safeLimit) break
  }
  return rows
}

function resolveCodexFile(target) {
  const wanted = String(target ?? '').trim()
  if (wanted === '') fail('missing Codex session id')
  const files = rolloutFiles()
  const exact = files.find((entry) => fileId(entry.file) === wanted)
  if (exact !== undefined) return exact.file
  const prefixed = files.filter((entry) => fileId(entry.file).startsWith(wanted))
  const ids = new Set(prefixed.map((entry) => fileId(entry.file)))
  if (ids.size > 1) fail(`"${wanted}" is ambiguous; candidates: ${[...ids].join(', ')}`)
  if (prefixed.length > 0) {
    prefixed.sort((left, right) => {
      try {
        return statSync(right.file).mtimeMs - statSync(left.file).mtimeMs
      } catch (_error) {
        return 0
      }
    })
    return prefixed[0].file
  }
  const match = listCodexSessions(MAX_LIMIT).find((row) => row.id === wanted || String(row.id).startsWith(wanted))
  if (match !== undefined) return match.file
  fail(`no Codex session matches "${wanted}" under ${codexSessionsRoot()}`)
}

/**
 * Read one Codex rollout into visible user/assistant messages.
 * @param target - full id, unique prefix, or rollout path.
 * @returns the session evidence record.
 */
export function readCodexSession(target) {
  const wanted = String(target ?? '').trim()
  const file = existsSync(wanted) && statSync(wanted).isFile() ? wanted : resolveCodexFile(wanted)
  const { entries, parseErrors } = parseJsonLines(readRolloutText(file))
  let meta = null
  let turn = 0
  let synthetic = 0
  const messages = []
  const recent = new Map()
  const firstUserHolder = { text: '' }

  const push = (role, text, line, value) => {
    let body = String(text ?? '').trim()
    if (body === '') return
    if (role === 'user') body = extractUserRequest(body).trim()
    if (body === '') return
    if (role === 'user' && messageKind(body) !== 'user') {
      synthetic += 1
      return
    }
    // response_item and event_msg mirror the same message a few lines apart.
    // Dedupe inside a short window so a genuine repeated prompt later survives.
    const key = `${role}:${body.replace(/\s+/g, ' ').trim()}`
    const previousLine = recent.get(key)
    if (previousLine !== undefined && line - previousLine <= 50) return
    recent.set(key, line)
    messages.push({
      role,
      text: body,
      locator: `L${line}`,
      time: stampOf(value?.timestamp),
      turn: turn || null,
    })
    if (role === 'user' && firstUserHolder.text === '') firstUserHolder.text = body
  }

  for (const { value, line } of entries) {
    if (!value || typeof value !== 'object') continue
    const payload = value.payload ?? {}
    if (value.type === 'session_meta') {
      meta = payload
      continue
    }
    if (value.type === 'event_msg' && payload.type === 'task_started') {
      turn += 1
      continue
    }
    if (value.type === 'response_item' && payload.type === 'message') {
      if (payload.role === 'user' || payload.role === 'assistant') {
        push(payload.role, partsText(payload.content), line, value)
      }
      continue
    }
    if (value.type !== 'event_msg') continue
    if (payload.type === 'user_message') {
      push('user', textOfCodexValue(payload.message ?? payload.text ?? payload.content), line, value)
    } else if (payload.type === 'agent_message') {
      push('assistant', textOfCodexValue(payload.message ?? payload.text ?? payload.content), line, value)
    } else if (payload.type === 'item_completed' && payload.item && typeof payload.item === 'object') {
      const item = payload.item
      if (item.type === 'UserMessage') push('user', textOfCodexValue(item.content), line, value)
      else if (item.type === 'AgentMessage') push('assistant', textOfCodexValue(item.content), line, value)
    } else if (payload.type === 'task_complete' && typeof payload.last_agent_message === 'string') {
      push('assistant', payload.last_agent_message, line, value)
    }
  }

  const title = firstUserHolder.text !== '' ? summarizeTitle(firstUserHolder.text) : ''
  const notes = []
  if (parseErrors > 0) notes.push(`跳过 ${parseErrors} 行无法解析的日志`)
  if (synthetic > 0) notes.push(`已忽略 ${synthetic} 条 Codex 注入上下文`)

  return {
    platform: 'codex',
    id: typeof meta?.session_id === 'string' ? meta.session_id
      : typeof meta?.id === 'string' ? meta.id : fileId(file),
    title,
    cwd: typeof meta?.cwd === 'string' ? meta.cwd : '',
    createdAt: stampOf(meta?.timestamp),
    route: null,
    messages,
    range: messages.length > 0 ? `${messages[0].locator}–${messages.at(-1).locator}` : '无可见消息',
    status: parseErrors > 0 ? 'partial' : 'complete',
    notes,
    stats: {
      records: entries.length,
      messages: messages.length,
      synthetic,
      parseErrors,
      truncatedTail: false,
      skippedFrames: 0,
    },
  }
}

/* ------------------------------------------------------------------ */
/* Dispatchers                                                         */
/* ------------------------------------------------------------------ */

export function listSessions(source, options = {}) {
  return source === 'codex'
    ? listCodexSessions(options.limit, { archived: options.archived })
    : listDshSessions(options.limit)
}

export function readSession(source, target) {
  return source === 'codex' ? readCodexSession(target) : readDshSession(target)
}

export function shortId(id) {
  return String(id ?? '')
    .replace(/^session-/, '')
    .replace(/[^A-Za-z0-9-]/g, '')
    .slice(0, 8) || 'session'
}
