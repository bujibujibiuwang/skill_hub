/**
 * Codex rollout support for the Session trace bundle.
 *
 * Codex CLI and Codex Desktop write one JSONL rollout per session under
 * `$CODEX_HOME/sessions/<year>/<month>/<day>/rollout-*.jsonl` (newer builds
 * compress the same bytes as `.jsonl.zst`). This module lists those sessions
 * and translates one rollout into the shared trace model, so a Codex session
 * renders into the same standalone HTML report as a DSH session.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { zstdDecompressSync } from 'node:zlib'
import { buildHtml, buildModel } from './trace-render.js'

const ZSTD_MAGIC = 0xfd2fb528
const DEFAULT_MAX_CHARS = 30000
const DEFAULT_LIMIT = 30
const MAX_CACHE = 500

/** Cached rollout summaries, keyed by file; re-read only when size or mtime changes. */
const summaries = new Map()

/**
 * Abort the current operation with a readable message.
 * @param message - why the operation cannot continue.
 * @param code - `2` for a resolution failure (unknown/ambiguous session).
 * @returns never.
 */
function fail(message, code = 1) {
  const error = new Error(String(message))
  error.exitCode = code
  throw error
}

/** Codex home directory (`CODEX_HOME`, else `~/.codex`). */
function codexHome() {
  return process.env.CODEX_HOME || join(homedir(), '.codex')
}

/** Root of Codex's session logs. */
function sessionsRoot() {
  return join(codexHome(), 'sessions')
}

/** Root of Codex's archived sessions. */
function archivedRoot() {
  return join(codexHome(), 'archived_sessions')
}

/**
 * Collect every rollout file under both the live and archived session roots.
 * @returns rollout files, each flagged with whether it is archived.
 */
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
  walk(sessionsRoot(), false)
  walk(archivedRoot(), true)
  return found
}

/**
 * Read one rollout as text, decoding the zstd frame when the file is compressed.
 * @param file - rollout path.
 * @returns the JSONL text.
 */
function readRolloutText(file) {
  const raw = readFileSync(file)
  if (raw.length >= 4 && raw.readUInt32LE(0) === ZSTD_MAGIC) {
    return zstdDecompressSync(raw).toString('utf8')
  }
  return raw.toString('utf8')
}

/**
 * Parse JSONL text into events, skipping blank and malformed lines.
 * @param text - JSONL text.
 * @returns the parsed events.
 */
function parseEvents(text) {
  const events = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    try {
      events.push(JSON.parse(line))
    } catch (_error) {
      // A truncated trailing line while Codex is still writing is expected.
    }
  }
  return events
}

/**
 * Join the text parts of a Codex content array, or return a plain string.
 * @param content - Codex `content`/`output`/`summary` value.
 * @returns the concatenated text.
 */
function partsText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const part of content) {
    if (typeof part === 'string') parts.push(part)
    else if (part && typeof part.text === 'string') parts.push(part.text)
  }
  return parts.filter(Boolean).join('\n')
}

/** First meaningful line of a text, clipped for a session list title. */
function summarizeTitle(text) {
  const line = String(text ?? '').replace(/\s+/g, ' ').trim()
  return line.length > 80 ? `${line.slice(0, 80)}…` : line
}

/**
 * Split one inter-agent message into its envelope metadata and body.
 * Codex wraps it as `Message Type: …\nTask name: …\n…\nPayload:\n<body>`.
 * @returns the message type, if present, and the body.
 */
function parseAgentMessage(text) {
  const kind = /^Message Type:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? ''
  const marker = text.indexOf('\nPayload:')
  const body = marker >= 0 ? text.slice(marker + '\nPayload:'.length).replace(/^\n+/, '') : text
  return { kind, text: body.trim() }
}

/**
 * Classify a user-role message: Codex injects environment and instruction
 * blocks as user messages, and only a plain one is the real request.
 * @param text - message text.
 * @returns the injection kind, or 'user' for a real request.
 */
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
  return 'user'
}

/** The session UUID encoded in a rollout filename. */
function fileId(file) {
  const match = basename(file).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  return match ? match[0] : basename(file).replace(/^rollout-/, '').replace(/\.jsonl(\.zst)?$/, '')
}

/** Parse a Codex ISO timestamp to epoch milliseconds. */
function stampOf(value) {
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

/**
 * Read one rollout's list summary (identity, title, cwd, turn count).
 * @param file - rollout path.
 * @returns the summary row.
 */
function readSummary(file, archived) {
  let info
  try {
    info = statSync(file)
  } catch (error) {
    return { id: fileId(file), file, title: '', cwd: '', createdAt: null, turns: 0, records: 0, size: 0, updated: 0, error: String(error?.message ?? error) }
  }
  const key = `${info.size}:${info.mtimeMs}`
  const cached = summaries.get(file)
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
    const events = parseEvents(readRolloutText(file))
    let meta = null
    let title = ''
    let turns = 0
    for (const event of events) {
      const payload = event?.payload
      if (meta === null && event?.type === 'session_meta') meta = payload ?? {}
      if (event?.type === 'event_msg' && payload?.type === 'task_started') turns += 1
      if (title === '' && event?.type === 'response_item' && payload?.type === 'message' && payload.role === 'user') {
        const text = partsText(payload.content)
        if (messageKind(text) === 'user') title = summarizeTitle(text)
      }
    }
    const id = meta?.session_id || meta?.id || base.id
    const summary = {
      ...base,
      id,
      title,
      cwd: typeof meta?.cwd === 'string' ? meta.cwd : '',
      createdAt: stampOf(meta?.timestamp),
      turns,
      records: events.length,
    }
    if (summaries.size > MAX_CACHE) summaries.clear()
    summaries.set(file, { key, summary })
    return { ...summary }
  } catch (error) {
    return { ...base, error: String(error?.message ?? error) }
  }
}

/**
 * List the most recently written Codex sessions, one row per session id.
 * @param limit - maximum rows.
 * @param options - `archived: 'all' | 'live' | 'archived'`.
 * @returns session rows, newest first.
 */
export function listCodexSessions(limit = DEFAULT_LIMIT, options = {}) {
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
    const row = readSummary(entry.file, entry.archived)
    if (seen.has(row.id)) continue
    seen.add(row.id)
    rows.push(row)
    if (rows.length >= limit) break
  }
  return rows
}

/**
 * Resolve a session id (exact or unique prefix) to its rollout file.
 * @param target - session id from the report request.
 * @returns the rollout path.
 */
function resolveCodexFile(target) {
  const wanted = String(target ?? '').trim()
  if (wanted === '') fail('missing Codex session id', 2)
  // The UUID is part of the filename, so an id match needs no log decoding.
  const files = rolloutFiles()
  const exact = files.find((entry) => fileId(entry.file) === wanted)
  if (exact !== undefined) return exact.file
  const prefixed = files.filter((entry) => fileId(entry.file).startsWith(wanted))
  const ids = new Set(prefixed.map((entry) => fileId(entry.file)))
  if (ids.size > 1) fail(`"${wanted}" is ambiguous; candidates: ${[...ids].join(', ')}`, 2)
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
  const match = listCodexSessions(200).find((row) => row.id === wanted || String(row.id).startsWith(wanted))
  if (match !== undefined) return match.file
  fail(`no Codex session matches "${wanted}" under ${sessionsRoot()}`, 2)
}

/**
 * Translate one rollout's events into the DSH-like records the shared model
 * consumes: turns close at `task_complete`, steps at each token-usage record.
 * @param events - parsed rollout events.
 * @param options - `maxChars` and the fallback session id.
 * @returns DSH-shaped trace records.
 */
function toRecords(events, options) {
  const records = []
  const outputs = new Map()

  const emit = (type, time, data) => records.push({ type, time, data })
  let turn = 0
  let step = 0
  let turnOpen = false
  let stepOpen = false
  let responseEnded = false
  let responseEnd = null
  let systemPrompt = false
  let title = ''
  let modelName = ''
  let lastTime = null

  const remember = (time) => {
    if (typeof time === 'number' && Number.isFinite(time)) lastTime = time
    return time
  }
  const closeStep = (time) => {
    if (!stepOpen) return
    emit('step/end', remember(time), { turn, step })
    stepOpen = false
  }
  const openStep = (time) => {
    if (stepOpen) return
    step += 1
    stepOpen = true
    emit('step/start', remember(time), { turn, step })
  }
  const openTurn = (time) => {
    closeStep(time)
    if (turnOpen) emit('turn/end', remember(time), { turn, reason: { kind: 'completed' } })
    turn += 1
    step = 0
    turnOpen = true
    emit('turn/start', remember(time), { turn })
  }
  const beginActivity = (time) => {
    if (responseEnded) {
      closeStep(responseEnd)
      responseEnded = false
      responseEnd = null
    }
    if (!turnOpen) openTurn(time)
    openStep(time)
  }
  const beginResponseEnd = (time) => {
    responseEnded = true
    responseEnd = time
  }

  // Pair tool outputs first: a result can arrive after the response that
  // produced its call, and the report always shows it under the call.
  for (const event of events) {
    const payload = event?.payload
    if (!payload) continue
    const type = payload.type
    if (type !== 'custom_tool_call_output' && type !== 'function_call_output') continue
    const key = payload.call_id || payload.id
    if (!key) continue
    outputs.set(key, {
      text: partsText(payload.output),
      time: stampOf(event.timestamp),
      isError: payload.status === 'failed' || payload.status === 'error',
    })
  }

  for (const event of events) {
    const payload = event?.payload
    if (!payload) continue
    const time = remember(stampOf(event.timestamp))
    switch (event.type) {
      case 'session_meta': {
        // buildModel reads identity from the record itself, not `data`.
        records.push({
          type: 'session',
          time,
          id: payload.session_id || payload.id || options.fallbackId,
          cwd: payload.cwd,
          createdAt: stampOf(payload.timestamp),
          version: payload.cli_version,
        })
        const instructions = payload.base_instructions?.text
        if (typeof instructions === 'string' && instructions !== '' && !systemPrompt) {
          systemPrompt = true
          emit('system/message', time, { message: { content: [{ type: 'text', text: instructions }] } })
        }
        break
      }
      case 'turn_context': {
        if (typeof payload.model === 'string' && payload.model !== '' && payload.model !== modelName) {
          modelName = payload.model
          emit('request/context', time, { provider: 'openai', model: payload.model })
        }
        if (typeof payload.approval_policy === 'string') emit('approval/policy', time, { policy: payload.approval_policy })
        const sandbox = payload.sandbox_policy?.type
        if (typeof sandbox === 'string') emit('sandbox/mode', time, { mode: sandbox })
        break
      }
      case 'event_msg': {
        if (payload.type === 'task_started') {
          openTurn(typeof payload.started_at === 'number' ? payload.started_at * 1000 : time)
        } else if (payload.type === 'task_complete') {
          closeStep(typeof payload.completed_at === 'number' ? payload.completed_at * 1000 : time)
          if (turnOpen) emit('turn/end', remember(typeof payload.completed_at === 'number' ? payload.completed_at * 1000 : time), { turn, reason: { kind: 'completed' } })
          turnOpen = false
          stepOpen = false
          responseEnded = false
          responseEnd = null
        } else if (payload.type === 'turn_aborted') {
          const endAt = typeof payload.completed_at === 'number' ? payload.completed_at * 1000 : time
          closeStep(endAt)
          if (turnOpen) emit('turn/end', remember(endAt), { turn, reason: { kind: typeof payload.reason === 'string' ? payload.reason : 'interrupted' } })
          turnOpen = false
          stepOpen = false
          responseEnded = false
          responseEnd = null
        } else if (payload.type === 'token_count') {
          beginResponseEnd(time)
        }
        break
      }
      case 'token_usage_record': {
        beginResponseEnd(time)
        break
      }
      case 'response_item': {
        if (payload.type === 'message') {
          const text = partsText(payload.content)
          if (payload.role === 'user') {
            if (responseEnded) {
              closeStep(responseEnd)
              responseEnded = false
              responseEnd = null
            }
            if (!turnOpen) openTurn(time)
            openStep(time)
            const kind = messageKind(text)
            if (kind === 'user' && title === '') title = summarizeTitle(text)
            // buildModel reads only `type: 'text'` blocks, while Codex uses
            // input_text/output_text parts; normalize to one text block.
            emit('user/message', time, {
              id: payload.id,
              content: [{ type: 'text', text }],
              source: { kind },
            })
          } else if (payload.role === 'assistant' && text !== '') {
            beginActivity(time)
            emit('assistant/message', time, { message: { content: [{ type: 'text', text }] } })
          } else if (payload.role === 'developer' && text !== '' && !systemPrompt) {
            systemPrompt = true
            emit('system/message', time, { message: { content: [{ type: 'text', text }] } })
          }
        } else if (payload.type === 'agent_message') {
          const text = partsText(payload.content)
          if (text !== '') {
            beginActivity(time)
            const author = String(payload.author ?? '')
            const name = author.split('/').filter(Boolean).pop() ?? author
            const parsed = parseAgentMessage(text)
            emit('agent/message', time, { name: name || 'agent', kind: parsed.kind, text: parsed.text })
          }
        } else if (payload.type === 'reasoning') {
          const text = partsText(payload.summary) || partsText(payload.content)
          if (text !== '') {
            beginActivity(time)
            emit('assistant/message', time, { message: { content: [{ type: 'reasoning', text }] } })
          }
        } else if (payload.type === 'custom_tool_call' || payload.type === 'function_call') {
          beginActivity(time)
          const callId = payload.call_id || payload.id
          emit('tool/call', time, {
            callId,
            name: payload.name || 'tool',
            arguments: payload.input ?? payload.arguments ?? '',
          })
          const output = outputs.get(callId)
          if (output !== undefined) {
            emit('tool/result', output.time ?? time, {
              toolCallId: callId,
              message: {
                content: [{ type: 'text', text: output.text }],
                isError: output.isError === true,
              },
            })
          }
        }
        break
      }
      default:
        break
    }
  }

  const end = lastTime ?? Date.now()
  if (stepOpen) closeStep(end)
  if (turnOpen) emit('turn/end', end, { turn, reason: { kind: 'completed' } })
  if (title !== '') emit('session/title', end, { title })
  return { records }
}

/**
 * Render one Codex session into the shared standalone HTML report.
 * @param target - session id (exact or unique prefix).
 * @param options - optional `maxChars` per message or tool result.
 * @returns the report HTML, identity fields, and counts.
 */
export function renderCodexReport(target, options = {}) {
  const maxChars = Math.max(1000, Number(options.maxChars) || DEFAULT_MAX_CHARS)
  const file = resolveCodexFile(target)
  const events = parseEvents(readRolloutText(file))
  if (events.length === 0) fail(`no records decoded from ${file}`)
  const meta = events.find((event) => event?.type === 'session_meta')?.payload
  const sessionId = meta?.session_id || meta?.id || fileId(file)
  const { records } = toRecords(events, { maxChars, fallbackId: sessionId })
  const model = buildModel(records, maxChars)
  if (!model.meta) model.meta = { id: sessionId, cwd: meta?.cwd ?? '' }
  const html = buildHtml(model, { maxChars, source: 'codex', highlights: options.highlights ?? new Set(), sessionMarked: options.sessionMarked === true })
  const shortId = `codex-${String(sessionId).replace(/[^A-Za-z0-9]/g, '').slice(0, 8)}`
  return {
    sessionId,
    shortId,
    source: 'codex',
    title: model.title,
    cwd: model.meta?.cwd ?? '',
    html,
    summary: {
      sessionId,
      title: model.title,
      turns: model.turns.length,
      steps: model.turns.reduce((sum, turn) => sum + turn.steps.length, 0),
      toolCalls: model.counts.toolCalls,
      errors: model.counts.errors,
      warnings: model.counts.warnings,
      records: model.counts.records,
      bytes: Buffer.byteLength(html),
      truncatedTail: false,
      skippedFrames: 0,
      source: 'codex',
    },
  }
}
