#!/usr/bin/env node
/**
 * Render a DeepSeek Harness v4 session log into a standalone HTML trajectory.
 *
 * Input is a session id, a session directory, or a session.v4.jsonl.zstd path.
 * The log is a sequence of independently compressed zstd frames appended per
 * write, so it must be decoded frame by frame before parsing the JSONL.
 *
 * The bundle imports `listRecentSessions` and `renderSessionReport` from this
 * module; running the file directly keeps the skill's CLI behavior.
 *
 * Usage: node trace-render.js <session-id|path> [--out <file>] [--max-chars N]
 *        node trace-render.js --list [--limit N] [--json]
 */

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { homedir } from 'node:os'
import { zstdDecompressSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { turnKey } from './highlights.js'

const ZSTD_MAGIC = 0xfd2fb528
const SKIPPABLE_MIN = 0x184d2a50
const SKIPPABLE_MAX = 0x184d2a5f
const DEFAULT_MAX_CHARS = 30000
const REASON_LABEL = {
  completed: '完成',
  cancelled: '取消',
  aborted: '中止',
  interrupted: '中断',
  error: '错误',
  failed: '失败',
}

/**
 * Abort the current operation with a readable message.
 *
 * The library form throws: a Host route must answer with an error instead of
 * ending the DSH process. The CLI wrapper prints the message and exits.
 */
function fail(message, code = 1) {
  const error = new Error(String(message))
  error.exitCode = code
  throw error
}

function parseArgs(argv) {
  const options = {
    target: null,
    out: null,
    open: false,
    list: false,
    json: false,
    limit: 20,
    maxChars: DEFAULT_MAX_CHARS,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--out' || arg === '-o') options.out = argv[++i] ?? fail('--out needs a path', 2)
    else if (arg === '--max-chars') options.maxChars = Math.max(1000, Number(argv[++i]) || DEFAULT_MAX_CHARS)
    else if (arg === '--limit') options.limit = Number(argv[++i]) || 20
    else if (arg === '--open') options.open = true
    else if (arg === '--list') options.list = true
    else if (arg === '--json') options.json = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg.startsWith('-')) fail(`unknown option ${arg}`, 2)
    else if (options.target === null) options.target = arg
    else fail(`unexpected argument ${arg}`, 2)
  }
  return options
}

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function sessionsRoot() {
  return join(dshHome(), 'sessions')
}

function readU32(buffer, offset) {
  return buffer.readUInt32LE(offset)
}

/**
 * Split concatenated zstd frames. Each frame is decompressed separately later
 * because Node's zstd binding stops after the first frame of a concatenation.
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

function decodeFrames(buffer) {
  const { frames, truncatedTail } = splitZstdFrames(buffer)
  const parts = []
  let skipped = 0
  for (const frame of frames) {
    try {
      parts.push(zstdDecompressSync(frame))
    } catch (error) {
      skipped += 1
    }
  }
  return { text: Buffer.concat(parts).toString('utf8'), frames: frames.length, skipped, truncatedTail }
}

function parseRecords(text) {
  const records = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (!line) continue
    try {
      records.push(JSON.parse(line))
    } catch (error) {
      // Only a torn final line is tolerable; malformed middle lines are a log problem.
      if (i < lines.length - 1) console.error(`render-trace: skipped malformed log line ${i + 1}`)
    }
  }
  return records
}

function sessionFilesIn(directory) {
  const candidates = []
  for (const name of readdirSync(directory)) {
    if (name.endsWith('.jsonl.zstd') || name.endsWith('.jsonl')) candidates.push(join(directory, name))
  }
  return candidates
}

function isSessionDir(path) {
  try {
    return statSync(path).isDirectory() && sessionFilesIn(path).length > 0
  } catch (error) {
    return false
  }
}

function pickLogFile(path) {
  if (isSessionDir(path)) {
    const files = sessionFilesIn(path).sort((a, b) => (a.includes('session.v') ? -1 : 0) - (b.includes('session.v') ? -1 : 0))
    return files[0]
  }
  return path
}

function listSessions() {
  const root = sessionsRoot()
  const rows = []
  if (!existsSync(root)) return rows
  for (const project of readdirSync(root)) {
    const projectDir = join(root, project)
    let names
    try {
      names = readdirSync(projectDir, { withFileTypes: true })
    } catch (error) {
      continue
    }
    for (const entry of names) {
      if (!entry.isDirectory()) continue
      const dir = join(projectDir, entry.name)
      const files = sessionFilesIn(dir)
      if (files.length === 0) continue
      const file = pickLogFile(dir)
      const info = statSync(file)
      rows.push({
        id: entry.name,
        path: dir,
        file,
        project: project.replace(/^--|--$/g, '').replace(/-/g, '/'),
        size: info.size,
        updated: info.mtimeMs,
      })
    }
  }
  rows.sort((a, b) => b.updated - a.updated)
  return rows
}

/** Cached summaries keyed by log path; a row is re-read only when its size or mtime changes. */
const summaryCache = new Map()

function readSummary(row) {
  const cacheKey = `${row.size}:${row.updated}`
  const cached = summaryCache.get(row.file)
  if (cached !== undefined && cached.key === cacheKey) return { ...cached.summary }
  try {
    const raw = readFileSync(row.file)
    const data = raw.length >= 4 && readU32(raw, 0) === ZSTD_MAGIC
      ? decodeFrames(raw)
      : { text: raw.toString('utf8') }
    const records = parseRecords(data.text)
    const meta = records.find((record) => record.type === 'session')
    const title = records.filter((record) => record.type === 'session/title').at(-1)
    const turns = records.filter((record) => record.type === 'turn/start').length
    const summary = {
      ...row,
      title: title?.data?.title ?? '',
      cwd: meta?.cwd ?? '',
      createdAt: meta?.createdAt ?? null,
      turns,
      records: records.length,
    }
    if (summaryCache.size > 500) summaryCache.clear()
    summaryCache.set(row.file, { key: cacheKey, summary })
    return { ...summary }
  } catch (error) {
    return { ...row, title: '', cwd: '', createdAt: null, turns: 0, records: 0, error: String(error.message || error) }
  }
}

function resolveTarget(target) {
  if (existsSync(target)) {
    const absolute = resolve(target)
    if (statSync(absolute).isDirectory() && !isSessionDir(absolute)) {
      fail(`directory has no session log: ${absolute}`, 2)
    }
    return { file: pickLogFile(absolute), label: absolute }
  }
  const wanted = target.replace(/^session-/, '')
  const matches = []
  for (const row of listSessions()) {
    const name = row.id.replace(/^session-/, '')
    if (name === wanted || name.startsWith(wanted)) matches.push(row)
  }
  if (matches.length === 0) fail(`no session matches "${target}" under ${sessionsRoot()}`, 2)
  if (matches.length > 1) {
    fail(`"${target}" is ambiguous; candidates: ${matches.map(match => match.id).join(', ')}`, 2)
  }
  return { file: matches[0].file, label: matches[0].id }
}

function textOfMessage(message) {
  if (!message || !Array.isArray(message.content)) return ''
  return message.content
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      if (block.type === 'text' && typeof block.text === 'string') return block.text
      if (block.type === 'image') return '[图片内容未内嵌]'
      return ''
    })
    .filter(Boolean)
    .join('\n')
}

function clip(text, maxChars) {
  if (typeof text !== 'string') text = String(text ?? '')
  if (text.length <= maxChars) return { text, truncated: false, length: text.length }
  return { text: `${text.slice(0, maxChars)}\n\n…(已截断，原长 ${text.length} 字符)`, truncated: true, length: text.length }
}

function prettyJson(raw) {
  if (typeof raw !== 'string') return typeof raw === 'object' ? JSON.stringify(raw, null, 2) : String(raw ?? '')
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch (error) {
    return raw
  }
}

/**
 * Recognize an inter-agent user-role message and turn it into an agent bubble.
 *
 * DSH stores subagent results inside a `user/message` whose source is
 * `subagent-settled`, and messages sent to a subagent as an `agent-message`.
 * Both carry an English envelope followed by the real body; treating them as
 * injected context would hide the reviewer's answer while leaving only the
 * `subagent` tool call visible.
 *
 * @returns `{ name, label, text }` for an inter-agent message, otherwise null.
 */
function interAgentMessage(data) {
  const source = data.source || {}
  const sourceKind = source.kind ?? 'user'
  if (sourceKind !== 'subagent-settled' && sourceKind !== 'agent-message') return null
  const text = textOfMessage(data)
  if (sourceKind === 'agent-message') {
    const match = /^Agent\s+(.+?)\s+sent a message:\s*\n?/i.exec(text)
    return {
      name: match?.[1]?.trim() || 'agent',
      label: '',
      text: match ? text.slice(match[0].length) : text,
    }
  }
  const summary = typeof source.summary === 'string' ? source.summary : ''
  const name = /subagent\s+(\S+)/i.exec(summary)?.[1]
    ?? /subagent\s+(\S+)/i.exec(text)?.[1]
    ?? 'subagent'
  let body = text
  const marker = text.indexOf('\nIts closing message:')
  if (marker >= 0 && (!summary || text.startsWith(summary))) {
    body = text.slice(marker + '\nIts closing message:'.length).replace(/^\s+/, '')
  } else if (summary && text.startsWith(summary)) {
    body = text.slice(summary.length).replace(/^\s+/, '')
  }
  return {
    name,
    label: REASON_LABEL[source.stopReason] || source.stopReason || '',
    text: body || summary || text,
  }
}

function buildModel(records, maxChars) {
  const model = {
    meta: null,
    settings: {},
    title: '',
    route: null,
    systemPrompt: '',
    turns: [],
    counts: { records: records.length, synthetic: 0, toolCalls: 0, errors: 0 },
    startTime: null,
    endTime: null,
  }
  let turn = null
  let step = null
  let pending = []
  const tools = new Map()

  const openTurn = (data, time) => {
    turn = { turn: data.turn, startTime: time, endTime: null, reason: null, steps: [] }
    model.turns.push(turn)
    step = null
  }
  const openStep = (data, time) => {
    if (!turn) openTurn({ turn: data.turn }, time)
    step = { turn: data.turn, step: data.step, startTime: time, endTime: null, items: [] }
    if (pending.length) {
      step.items.push(...pending)
      pending = []
    }
    turn.steps.push(step)
  }
  const pushItem = (item) => {
    if (step) step.items.push(item)
    else pending.push(item)
  }

  for (const record of records) {
    const data = record.data || {}
    const time = typeof record.time === 'number' ? record.time : null
    switch (record.type) {
      case 'session':
        model.meta = {
          id: record.id,
          version: record.version,
          createdAt: record.createdAt,
          cwd: record.cwd,
          preset: record.agentPreset,
          seeded: record.isSeeded,
          delegationDepth: record.delegationDepth,
        }
        break
      case 'permission/preset':
        model.settings.permission = data.preset
        break
      case 'sandbox/mode':
        model.settings.sandbox = data.mode
        break
      case 'approval/policy':
        model.settings.approval = data.policy
        break
      case 'session/title':
        if (data.title) model.title = data.title
        break
      case 'request/context':
        model.route = {
          provider: data.provider,
          model: data.model,
          contextWindow: data.contextWindow,
        }
        break
      case 'system/message':
        if (!model.systemPrompt) model.systemPrompt = textOfMessage(data.message)
        break
      case 'turn/start':
        openTurn(data, time)
        break
      case 'step/start':
        openStep(data, time)
        break
      case 'user/message': {
        const agent = interAgentMessage(data)
        if (agent) {
          pushItem({ kind: 'agent', time, ...agent })
          break
        }
        const text = textOfMessage(data)
        const sourceKind = data.source?.kind ?? 'user'
        const item = {
          kind: 'user',
          id: data.id,
          time,
          text,
          sourceKind,
          synthetic: sourceKind !== 'user',
        }
        if (item.synthetic) model.counts.synthetic += 1
        pushItem(item)
        break
      }
      case 'assistant/message': {
        const message = data.message || {}
        for (const block of Array.isArray(message.content) ? message.content : []) {
          if (!block || typeof block !== 'object') continue
          if (block.type === 'reasoning' && typeof block.text === 'string') {
            pushItem({ kind: 'reasoning', time, text: block.text })
          } else if (block.type === 'text' && typeof block.text === 'string') {
            pushItem({ kind: 'assistant', time, text: block.text })
          } else if (block.type === 'tool-call') {
            const item = {
              kind: 'tool',
              time,
              callId: block.id,
              name: block.name || 'tool',
              args: prettyJson(block.arguments ?? ''),
              result: null,
              resultTime: null,
              isError: false,
              job: null,
            }
            model.counts.toolCalls += 1
            tools.set(item.callId, item)
            pushItem(item)
          }
        }
        break
      }
      case 'agent/message': {
        pushItem({ kind: 'agent', time, name: data.name || 'agent', label: data.kind || '', text: data.text || '' })
        break
      }
      case 'tool/call': {
        const item = tools.get(data.callId)
        if (item) item.time = item.time ?? time
        else {
          const created = {
            kind: 'tool',
            time,
            callId: data.callId,
            name: data.name || 'tool',
            args: prettyJson(data.arguments ?? ''),
            result: null,
            resultTime: null,
            isError: false,
            job: null,
          }
          model.counts.toolCalls += 1
          tools.set(created.callId, created)
          pushItem(created)
        }
        break
      }
      case 'tool/result': {
        const message = data.message || {}
        const callId = data.toolCallId || message.toolCallId
        let item = tools.get(callId)
        if (!item) {
          item = {
            kind: 'tool',
            time,
            callId,
            name: 'tool',
            args: '',
            result: null,
            resultTime: null,
            isError: false,
            job: null,
          }
          tools.set(callId, item)
          pushItem(item)
        }
        item.result = textOfMessage(message)
        item.resultTime = time
        item.isError = message.isError === true
        if (item.isError) model.counts.errors += 1
        break
      }
      case 'job/settled': {
        const callId = data.toolCall?.callId
        const item = callId ? tools.get(callId) : null
        if (item) {
          item.job = {
            jobId: data.jobId,
            status: data.status,
            startedAt: data.startedAt,
            finishedAt: data.finishedAt,
            detail: data.detail,
          }
        }
        break
      }
      case 'approval/asked':
        pushItem({
          kind: 'approval',
          time,
          status: 'asked',
          toolName: data.toolName,
          reason: data.reason,
          id: data.id,
        })
        break
      case 'approval/decided':
        pushItem({
          kind: 'approval',
          time,
          status: 'decided',
          outcome: data.outcome,
          id: data.id,
        })
        break
      case 'step/end':
        if (step && step.step === data.step) {
          step.endTime = time
          step = null
        }
        break
      case 'turn/end':
        if (turn && turn.turn === data.turn) {
          turn.endTime = time
          turn.reason = data.reason?.kind ?? null
          turn = null
          step = null
        }
        break
      default:
        break
    }
  }

  // A user message can arrive before its step starts, and a cancelled session
  // can end without one; keep those items instead of dropping them.
  if (pending.length) {
    let targetTurn = model.turns.at(-1)
    if (!targetTurn) {
      targetTurn = { turn: 1, startTime: pending[0]?.time ?? null, endTime: null, reason: null, steps: [] }
      model.turns.push(targetTurn)
    }
    let targetStep = targetTurn.steps.at(-1)
    if (!targetStep) {
      targetStep = { turn: targetTurn.turn, step: 1, startTime: pending[0]?.time ?? null, endTime: null, items: [] }
      targetTurn.steps.push(targetStep)
    }
    targetStep.items.push(...pending)
    pending = []
  }

  const times = records.filter((record) => typeof record.time === 'number').map((record) => record.time)
  model.endTime = times.length ? Math.max(...times) : null
  if (turn) turn.endTime = turn.endTime ?? model.endTime
  model.startTime = model.meta?.createdAt ?? model.turns[0]?.startTime ?? null
  for (const t of model.turns) {
    if (t.endTime == null) t.endTime = model.endTime
    for (const s of t.steps) if (s.endTime == null) s.endTime = t.endTime
  }
  model.counts.warnings = 0
  for (const t of model.turns) {
    for (const s of t.steps) {
      for (const item of s.items) {
        if (item.kind === 'tool' && toolState(item).warn) model.counts.warnings += 1
      }
    }
  }
  model.title = model.title || '未命名会话'
  return model
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderInline(text) {
  let out = escapeHtml(text)
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
  out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
  return out
}

function renderMarkdown(source) {
  const text = String(source ?? '')
  const parts = []
  const fence = /```([^\n]*)\n([\s\S]*?)```/g
  let last = 0
  let match
  while ((match = fence.exec(text)) !== null) {
    if (match.index > last) parts.push({ kind: 'text', value: text.slice(last, match.index) })
    parts.push({ kind: 'code', value: match[2] })
    last = fence.lastIndex
  }
  if (last < text.length) parts.push({ kind: 'text', value: text.slice(last) })

  let html = ''
  for (const part of parts) {
    if (part.kind === 'code') {
      html += `<pre class="code-block">${escapeHtml(part.value)}</pre>`
      continue
    }
    const lines = part.value.split('\n')
    const buffer = []
    const flush = () => {
      if (!buffer.length) return
      const items = buffer.splice(0).map((line) => renderInline(line)).join('<br>')
      html += `<p>${items}</p>`
    }
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) {
        flush()
      } else if (/^#{1,6}\s+/.test(trimmed)) {
        flush()
        const level = Math.min(trimmed.match(/^#+/)[0].length + 2, 6)
        html += `<h${level}>${renderInline(trimmed.replace(/^#{1,6}\s+/, ''))}</h${level}>`
      } else if (/^>\s?/.test(trimmed)) {
        flush()
        html += `<blockquote>${renderInline(trimmed.replace(/^>\s?/, ''))}</blockquote>`
      } else if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        flush()
        html += '<hr>'
      } else if (/^[-*]\s+/.test(trimmed)) {
        flush()
        html += `<div class="md-li">• ${renderInline(trimmed.replace(/^[-*]\s+/, ''))}</div>`
      } else if (/^\d+\.\s+/.test(trimmed)) {
        flush()
        html += `<div class="md-li">${renderInline(trimmed)}</div>`
      } else {
        buffer.push(line)
      }
    }
    flush()
  }
  return html
}

function fmtTime(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function fmtDateTime(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function fmtDuration(ms) {
  if (ms == null || Number.isNaN(ms)) return '—'
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60000)
  const seconds = Math.round((ms % 60000) / 1000)
  return `${minutes}m ${seconds}s`
}

function exitCodeOf(item) {
  const match = /exit code:\s*(\d+)/i.exec(item.job?.detail || '')
  return match ? Number(match[1]) : null
}

function toolState(item) {
  const exitCode = exitCodeOf(item)
  const error = item.isError === true
  const jobStatus = item.job?.status
  const abnormalStatus = jobStatus != null && jobStatus !== 'completed' && jobStatus !== 'succeeded'
  return {
    exitCode,
    error,
    jobStatus,
    warn: !error && (abnormalStatus || (exitCode != null && exitCode !== 0)),
  }
}

function summarizeCounts(turn) {
  let tools = 0
  let errors = 0
  let warnings = 0
  for (const step of turn.steps) {
    for (const item of step.items) {
      if (item.kind === 'tool') {
        tools += 1
        const state = toolState(item)
        if (state.error) errors += 1
        if (state.warn) warnings += 1
      }
    }
  }
  return { tools, errors, warnings }
}

function argSummary(raw) {
  const text = String(raw ?? '')
  try {
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const key of ['command', 'file_path', 'path', 'target', 'query', 'name', 'pattern', 'question', 'description']) {
        const value = parsed[key]
        if (typeof value === 'string' && value.trim()) return value.trim().split('\n')[0].slice(0, 140)
      }
      return JSON.stringify(parsed).slice(0, 140)
    }
  } catch (error) {
    // Tool arguments are usually JSON; fall back to the first line otherwise.
  }
  return (text.split('\n').find((line) => line.trim()) || '').slice(0, 140)
}

function renderTool(item, maxChars) {
  const args = clip(item.args || '', maxChars)
  const result = item.result == null ? { text: '（没有结果记录）', truncated: false } : clip(item.result, maxChars)
  const lines = result.text ? result.text.split('\n').length : 0
  const duration = item.job?.startedAt != null && item.job?.finishedAt != null
    ? item.job.finishedAt - item.job.startedAt
    : item.resultTime != null && item.time != null ? item.resultTime - item.time : null
  const { exitCode, warn, jobStatus } = toolState(item)
  const status = item.isError ? '失败'
    : warn ? (exitCode != null ? `退出码 ${exitCode}` : jobStatus)
      : item.result == null ? '无结果' : '完成'
  const job = item.job?.detail && exitCode == null ? item.job.detail : ''
  const summary = argSummary(item.args)
  const resultOpen = item.isError || warn || lines <= 25
  return `
<article class="tool${item.isError ? ' is-error' : ''}${warn ? ' is-warn' : ''}" data-tool="${escapeHtml(item.name)}" data-call="${escapeHtml(item.callId)}">
  <header class="tool-head">
    <span class="tool-name">${escapeHtml(item.name)}</span>
    <span class="tool-status ${item.isError ? 'bad' : warn ? 'warn' : item.result == null ? 'idle' : 'ok'}">${status}</span>
    ${duration != null ? `<span class="tool-dur">${fmtDuration(duration)}</span>` : ''}
    ${job ? `<span class="tool-job">${escapeHtml(job)}</span>` : ''}
    <span class="tool-id">${escapeHtml(String(item.callId || '').slice(0, 18))}</span>
  </header>
  ${summary ? `<div class="tool-summary">${escapeHtml(summary)}</div>` : ''}
  <div class="tool-body">
    <details class="pane" ${args.text.length < 1200 ? 'open' : ''}>
      <summary>参数 <span class="dim">${args.text.length} 字符</span></summary>
      <pre class="pre">${escapeHtml(args.text)}</pre>
    </details>
    <details class="pane" ${resultOpen ? 'open' : ''}>
      <summary>结果 <span class="dim">${lines} 行${result.truncated ? ' · 已截断' : ''}</span></summary>
      <pre class="pre ${item.isError ? 'pre-error' : ''}">${escapeHtml(result.text)}</pre>
    </details>
  </div>
</article>`
}

function renderItem(item, maxChars) {
  if (item.kind === 'user') {
    return `<div class="msg user ${item.synthetic ? 'synthetic' : ''}">
      <div class="msg-head"><span class="avatar avatar-user" aria-hidden="true">你</span><span class="who">即将被AI取代的智障人类</span><span class="dim">${item.synthetic ? `注入 · ${escapeHtml(item.sourceKind)}` : fmtTime(item.time)}</span></div>
      <div class="msg-body">${renderMarkdown(clip(item.text, maxChars).text)}</div>
    </div>`
  }
  if (item.kind === 'assistant') {
    return `<div class="msg assistant">
      <div class="msg-head"><span class="avatar avatar-bot" aria-hidden="true">AI</span><span class="who">即将取代人类的超脑AI</span><span class="dim">${fmtTime(item.time)}</span></div>
      <div class="msg-body">${renderMarkdown(clip(item.text, maxChars).text)}</div>
    </div>`
  }
  if (item.kind === 'reasoning') {
    const body = clip(item.text, maxChars)
    return `<details class="reasoning">
      <summary>思考 <span class="dim">${body.length} 字符</span></summary>
      <pre class="pre reasoning-text">${escapeHtml(body.text)}</pre>
    </details>`
  }
  if (item.kind === 'agent') {
    const body = clip(item.text, maxChars)
    return `<div class="msg agent">
      <div class="msg-head"><span class="avatar avatar-agent" aria-hidden="true">A</span><span class="who">${escapeHtml(item.name)}</span>${item.label ? `<span class="chip small">${escapeHtml(item.label)}</span>` : ''}<span class="dim">${fmtTime(item.time)}</span></div>
      <div class="msg-body">${renderMarkdown(body.text)}</div>
    </div>`
  }
  if (item.kind === 'tool') return renderTool(item, maxChars)
  if (item.kind === 'approval') {
    const label = item.status === 'asked' ? '请求审批' : '审批结果'
    const detail = item.status === 'asked'
      ? `${item.toolName || '工具'} · ${item.reason || ''}`
      : `${item.outcome || ''}`
    return `<div class="approval ${item.status}"><span class="approval-label">${label}</span><span>${escapeHtml(detail)}</span></div>`
  }
  return ''
}

function renderTurn(turn, options) {
  const maxChars = options.maxChars
  const marked = options.highlights.has(turnKey(turn))
  const counts = summarizeCounts(turn)
  const duration = turn.endTime != null && turn.startTime != null ? turn.endTime - turn.startTime : null
  const steps = turn.steps.map((step) => {
    const stepDuration = step.endTime != null && step.startTime != null ? step.endTime - step.startTime : null
    const items = step.items.map((item) => renderItem(item, maxChars)).filter(Boolean).join('\n')
    return `<section class="step" id="turn-${turn.turn}-step-${step.step}">
      <div class="step-head"><span class="step-no">第 ${step.step} 步</span><span class="dim">${fmtTime(step.startTime)}</span>${stepDuration != null ? `<span class="chip small">${fmtDuration(stepDuration)}</span>` : ''}</div>
      ${items || '<div class="empty">（空步骤）</div>'}
    </section>`
  }).join('\n')
  return `<section class="turn${marked ? ' is-highlighted' : ''}" id="turn-${turn.turn}" data-turn="${turn.turn}" data-turn-key="${escapeHtml(turnKey(turn))}">
    <header class="turn-head">
      <div class="turn-title">
        <span class="turn-no">第 ${turn.turn} 轮</span>
        <span class="dim">${fmtTime(turn.startTime)}${turn.endTime ? ` → ${fmtTime(turn.endTime)}` : ''}</span>
        ${duration != null ? `<span class="chip">${fmtDuration(duration)}</span>` : ''}
        ${turn.reason ? `<span class="chip reason">${escapeHtml(REASON_LABEL[turn.reason] || turn.reason)}</span>` : ''}
      </div>
      <div class="turn-meta"><span class="chip small">${turn.steps.length} 步</span><span class="chip small">${counts.tools} 次工具</span>${counts.errors ? `<span class="chip small bad">${counts.errors} 错误</span>` : ''}${counts.warnings ? `<span class="chip small warn">${counts.warnings} 非零退出</span>` : ''}<button type="button" class="turn-mark" data-turn-key="${escapeHtml(turnKey(turn))}" aria-pressed="${marked}" title="标记为有效对话">${marked ? '★ 有效' : '☆ 标记有效'}</button></div>
    </header>
    ${steps}
  </section>`
}

function toolChips(model) {
  const counts = new Map()
  for (const turn of model.turns) {
    for (const step of turn.steps) {
      for (const item of step.items) {
        if (item.kind === 'tool') counts.set(item.name, (counts.get(item.name) || 0) + 1)
      }
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => `<button type="button" class="chip tool-filter active" data-filter="${escapeHtml(name)}">${escapeHtml(name)} <span class="chip-count">${count}</span></button>`)
    .join('')
}

function outline(model) {
  return model.turns.map((turn) => {
    const counts = summarizeCounts(turn)
    return `<a class="outline-link" href="#turn-${turn.turn}">
      <span class="outline-turn">第 ${turn.turn} 轮</span>
      <span class="outline-sub">${turn.steps.length} 步${counts.tools ? ` · ${counts.tools} 工具` : ''}${counts.errors ? ` · ${counts.errors} 错误` : ''}${counts.warnings ? ` · ${counts.warnings} 非零退出` : ''}</span>
      ${counts.errors ? '<span class="dot bad"></span>' : counts.warnings ? '<span class="dot warn"></span>' : ''}
    </a>`
  }).join('')
}

function totalDuration(model) {
  if (!model.startTime || !model.endTime) return null
  return model.endTime - model.startTime
}

function buildHtml(model, options) {
  const sessionMarked = options.sessionMarked === true
  const highlights = options.highlights instanceof Set ? options.highlights : new Set(options.highlights ?? [])
  const source = options.source ?? 'dsh'
  const sessionId = model.meta?.id || model.title
  const shortId = String(sessionId).replace(/^session-/, '')
  const totals = model.counts
  const title = `${model.title} · ${shortId.slice(0, 8)}`
  const metaBits = [
    model.meta?.cwd ? `<span title="${escapeHtml(model.meta.cwd)}">${escapeHtml(model.meta.cwd)}</span>` : '',
    model.route?.model ? `<span>${escapeHtml(model.route.model)}</span>` : '',
    model.meta?.preset ? `<span>${escapeHtml(model.meta.preset)}</span>` : '',
  ].filter(Boolean).join('<span class="sep">/</span>')

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(title)}</title>
<style>
:root {
  --bg: #f4f6fb; --panel: #ffffff; --ink: #1b2436; --muted: #5b6984; --faint: #8b96ad;
  --line: #e2e7f0; --line-strong: #c9d2e2; --accent: #3757c9; --accent-soft: #e9eeff;
  --ok: #0c7a5f; --ok-soft: #e3f4ec; --bad: #b8384d; --bad-soft: #fbe9ed;
  --warn: #9a6208; --warn-soft: #fdf1dc; --code: #f7f8fc;
  --shadow: 0 8px 28px rgba(27, 36, 54, .07);
  --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html { scroll-behavior: auto; scroll-padding-top: 108px; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 13px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif; }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
code { font-family: var(--mono); font-size: 12px; background: #eef1f8; padding: 1px 5px; border-radius: 5px; }
.top { position: sticky; top: 0; z-index: 20; background: rgba(244,246,251,.92); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); padding: 12px 22px 10px; }
.top-main { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: baseline; }
.top h1 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: .01em; }
.meta { display: flex; flex-wrap: wrap; gap: 4px 8px; color: var(--muted); font-size: 12px; }
.meta .sep { color: var(--faint); }
.id-chip { font-family: var(--mono); font-size: 11px; color: var(--muted); background: #fff; border: 1px solid var(--line); border-radius: 6px; padding: 1px 6px; }
.top-stats { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; background: #fff; border: 1px solid var(--line); color: var(--muted); font-size: 11px; white-space: nowrap; }
.chip.small { padding: 0 7px; font-size: 10.5px; }
.chip.bad { color: var(--bad); border-color: #f0c2cb; background: var(--bad-soft); }
.chip.warn { color: var(--warn); border-color: #f0d8a8; background: var(--warn-soft); }
.chip.ok { color: var(--ok); border-color: #bfe6d8; background: var(--ok-soft); }
.chip.reason { font-family: var(--mono); }
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 9px; }
.search { flex: 1 1 260px; max-width: 420px; position: relative; }
.search input { width: 100%; border: 1px solid var(--line-strong); background: #fff; border-radius: 8px; padding: 6px 10px 6px 30px; font: inherit; color: var(--ink); outline: none; }
.search input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
.search svg { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); width: 14px; height: 14px; color: var(--faint); pointer-events: none; }
.match-count { color: var(--faint); font-size: 11px; min-width: 62px; }
.toggle { display: inline-flex; align-items: center; gap: 5px; color: var(--muted); font-size: 12px; user-select: none; cursor: pointer; }
.toggle input { accent-color: var(--accent); }
.btn { border: 1px solid var(--line-strong); background: #fff; color: var(--muted); border-radius: 8px; padding: 5px 10px; font: inherit; font-size: 12px; cursor: pointer; }
.btn:hover { border-color: var(--accent); color: var(--accent); }
.tool-filters { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.tool-filter { cursor: pointer; }
.tool-filter.active { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
.tool-filter.off { opacity: .45; }
.chip-count { color: var(--faint); font-size: 10px; }
.layout { display: grid; grid-template-columns: 218px minmax(0, 1fr); gap: 20px; max-width: 1280px; margin: 0 auto; padding: 18px 22px 80px; }
.outline { position: sticky; top: 118px; align-self: start; max-height: calc(100vh - 140px); overflow: auto; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); }
.outline-title { font-size: 11px; text-transform: uppercase; letter-spacing: .12em; color: var(--faint); padding: 4px 8px 8px; }
.outline-link { display: flex; flex-direction: column; gap: 1px; padding: 7px 8px; border-radius: 8px; color: var(--ink); position: relative; }
.outline-link:hover { background: var(--accent-soft); text-decoration: none; }
.outline-link.active { background: var(--accent-soft); }
.outline-turn { font-size: 12px; font-weight: 600; }
.outline-sub { font-size: 10.5px; color: var(--faint); }
.dot { position: absolute; right: 10px; top: 13px; width: 6px; height: 6px; border-radius: 50%; background: var(--bad); }
.dot.warn { background: var(--warn); }
.main { min-width: 0; }
.system-prompt { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); padding: 8px 14px 12px; margin-bottom: 14px; }
.system-prompt > summary { cursor: pointer; color: var(--muted); font-size: 11.5px; }
.system-prompt .pre { max-height: 360px; }
.turn { margin-bottom: 22px; scroll-margin-top: 12px; }
.turn-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; align-items: center; padding: 8px 2px 10px; border-bottom: 1px solid var(--line-strong); margin-bottom: 12px; }
.turn-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.turn-no { font-size: 15px; font-weight: 700; }
.turn-meta { display: flex; gap: 5px; }
.turn.is-highlighted { border-left: 3px solid var(--ok); background: linear-gradient(90deg, var(--ok-soft), transparent 55%); border-radius: 8px; padding-left: 10px; }
.turn-mark { border: 1px solid var(--line-strong); background: #fff; color: var(--muted); border-radius: 999px; padding: 1px 8px; font: inherit; font-size: 10.5px; line-height: 1.5; cursor: pointer; white-space: nowrap; }
.turn-mark:hover { border-color: var(--ok); color: var(--ok); }
.turn-mark[aria-pressed="true"] { border-color: var(--ok); color: var(--ok); background: var(--ok-soft); }
.step { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); margin-bottom: 12px; overflow: hidden; }
.step-head { display: flex; align-items: center; gap: 8px; padding: 8px 14px; background: #fafbfe; border-bottom: 1px solid var(--line); }
.step-no { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--faint); }
.step > .msg, .step > .tool, .step > .reasoning, .step > .approval, .step > .empty { margin: 10px 14px; }
.step > .tool { margin: 10px 14px; }
.step > .msg + .msg, .step > .tool + .tool { margin-top: -2px; }
.msg { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: #fff; }
.msg.user { border-color: #c9d6ff; background: #f7f9ff; }
.msg.assistant { border-color: var(--line); }
.msg.agent { border-color: #d8e3f5; background: #f6f9ff; }
.msg.agent .msg-head { background: #eef5ff; }
.msg-head { display: flex; justify-content: space-between; gap: 10px; padding: 6px 12px; border-bottom: 1px solid var(--line); background: #fbfcff; font-size: 11px; }
.msg.user .msg-head { background: #eef3ff; }
.who { font-weight: 700; color: var(--muted); letter-spacing: .04em; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msg-body { padding: 10px 14px; }
.msg-body p { margin: 0 0 8px; }
.msg-body p:last-child { margin-bottom: 0; }
.msg-body h3, .msg-body h4, .msg-body h5 { margin: 6px 0 6px; font-size: 13px; }
.msg-body blockquote { margin: 6px 0; padding: 4px 10px; border-left: 3px solid var(--line-strong); color: var(--muted); }
.msg-body .md-li { margin: 2px 0 2px 6px; }
.code-block, .pre { font-family: var(--mono); font-size: 11.5px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; background: var(--code); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; margin: 6px 0 0; max-height: 520px; overflow: auto; }
.reasoning { border: 1px dashed var(--line-strong); border-radius: 10px; background: #fbfbfe; }
.reasoning > summary { cursor: pointer; padding: 6px 12px; color: var(--muted); font-size: 11.5px; }
.reasoning-text { border: 0; background: transparent; margin: 0; padding: 0 12px 10px; color: var(--muted); }
.tool { border: 1px solid var(--line); border-radius: 10px; background: #fff; overflow: hidden; }
.tool.is-error { border-color: #efc4cd; }
.tool.is-warn { border-color: #f0d8a8; }
.tool.is-warn .tool-head { background: var(--warn-soft); }
.tool-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 7px 12px; background: #fafbfe; border-bottom: 1px solid var(--line); }
.tool.is-error .tool-head { background: var(--bad-soft); }
.tool-name { font-family: var(--mono); font-weight: 700; font-size: 12px; color: var(--accent); }
.tool-status { font-size: 10.5px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); }
.tool-status.ok { color: var(--ok); background: var(--ok-soft); border-color: #bfe6d8; }
.tool-status.bad { color: var(--bad); background: #fff; border-color: #efc4cd; }
.tool-status.warn { color: var(--warn); background: var(--warn-soft); border-color: #f0d8a8; }
.tool-status.idle { color: var(--faint); }
.tool-dur, .tool-job { font-family: var(--mono); font-size: 10.5px; color: var(--muted); }
.tool-id { margin-left: auto; font-family: var(--mono); font-size: 10px; color: var(--faint); }
.tool-summary { padding: 4px 12px 0; font-family: var(--mono); font-size: 11px; color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tool-body { padding: 4px 12px 10px; }
.pane > summary { cursor: pointer; color: var(--muted); font-size: 11px; padding: 4px 0; }
.pre-error { color: var(--bad); }
.approval { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; padding: 6px 10px; border-radius: 8px; background: var(--warn-soft); color: var(--warn); font-size: 12px; }
.approval-label { font-weight: 700; }
.approval.decided { background: #f2f5fb; color: var(--muted); }
.empty { color: var(--faint); font-size: 12px; }
.dim { color: var(--faint); font-size: 11px; }
.synthetic { display: none; }
body.show-synthetic .synthetic { display: block; }
.avatar { display: none; }
/* Conversation view: the same records, arranged as a chat transcript. */
body.chat .main { max-width: 860px; margin: 0 auto; width: 100%; }
body.chat .turn { margin-bottom: 34px; }
body.chat .turn-head { justify-content: center; border-bottom: 0; padding: 6px 0 14px; gap: 6px; }
body.chat .turn-title { justify-content: center; align-items: center; }
body.chat .turn-no { font-size: 12px; font-weight: 600; color: var(--faint); letter-spacing: .1em; }
body.chat .turn-meta { justify-content: center; }
body.chat .step { background: transparent; border: 0; box-shadow: none; border-radius: 0; margin: 0; overflow: visible; }
body.chat .step-head { background: transparent; border: 0; justify-content: center; padding: 12px 0 2px; }
body.chat .step > .msg, body.chat .step > .tool, body.chat .step > .reasoning, body.chat .step > .approval { margin: 10px 0; }
body.chat .msg { max-width: 84%; border-radius: 16px; box-shadow: 0 1px 2px rgba(27,36,54,.06); }
body.chat .msg.user { margin-left: auto; background: var(--accent-soft); border-color: #cfd9ff; }
body.chat .msg.assistant { margin-right: auto; background: var(--panel); }
body.chat .msg.agent { margin-right: auto; background: #f3f7ff; border-color: #dbe5ff; }
body.chat .avatar-agent { background: #6b4fbb; }
body.chat .msg-head { justify-content: flex-start; gap: 8px; background: transparent; border-bottom: 0; padding: 8px 12px 0; }
body.chat .msg.user .msg-head { background: transparent; }
body.chat .msg-head .dim { margin-left: auto; }
body.chat .msg-body { padding: 4px 14px 12px; }
body.chat .avatar { display: inline-flex; width: 22px; height: 22px; border-radius: 50%; align-items: center; justify-content: center; flex: 0 0 auto; font-size: 10px; font-weight: 700; color: #fff; background: var(--accent); }
body.chat .avatar-bot { background: #2b3a55; }
body.chat .tool, body.chat .reasoning, body.chat .approval { max-width: 94%; margin-right: auto; }
body.chat .reasoning { background: #fbfbfe; }
body.chat .tool { box-shadow: 0 1px 2px rgba(27,36,54,.06); }
.view-switch { display: flex; align-items: center; border: 1px solid var(--line-strong); border-radius: 8px; overflow: hidden; }
.view-switch .btn { border: 0; border-radius: 0; padding: 5px 10px; }
.view-switch .btn.active { background: var(--accent-soft); color: var(--accent); }

@media (max-width: 860px) {
  .layout { grid-template-columns: 1fr; padding: 14px; }
  .outline { display: none; }
  .top { padding: 10px 14px; }
  .step > .msg, .step > .tool, .step > .reasoning, .step > .approval { margin: 8px 10px; }
}
</style>
</head>
<body class="chat" data-session-id="${escapeHtml(String(sessionId))}" data-session-source="${escapeHtml(source)}" data-highlight-endpoint="/session-trace/highlight">
<header class="top">
  <div class="top-main">
    <h1>${escapeHtml(model.title)}</h1>
    <span class="id-chip" title="${escapeHtml(sessionId)}">${escapeHtml(String(sessionId).slice(0, 22))}</span>
    <div class="meta">${metaBits}</div>
  </div>
  <div class="top-stats">
    <span class="chip">开始 ${fmtDateTime(model.startTime)}</span>
    <span class="chip">时长 ${fmtDuration(totalDuration(model))}</span>
    <span class="chip">${model.turns.length} 轮</span>
    <span class="chip">${model.turns.reduce((sum, turn) => sum + turn.steps.length, 0)} 步</span>
    <span class="chip">${totals.toolCalls} 次工具</span>
    ${totals.errors ? `<span class="chip bad">${totals.errors} 个错误</span>` : '<span class="chip">无错误</span>'}
    ${totals.warnings ? `<span class="chip warn">${totals.warnings} 个非零退出</span>` : ''}
    ${model.settings.permission ? `<span class="chip">权限 ${escapeHtml(model.settings.permission)}</span>` : ''}
    ${sessionMarked ? '<span class="chip warn">★ 有效会话</span>' : ''}
    <span class="chip" id="highlight-count">有效 0</span>
  </div>
  <div class="toolbar">
    <div class="view-switch" role="group" aria-label="视图">
      <button type="button" class="btn active" id="view-chat">对话</button>
      <button type="button" class="btn" id="view-ledger">时间线</button>
    </div>
    <label class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-4-4"></path></svg>
      <input id="q" type="search" placeholder="搜索消息、工具、结果（按 / 聚焦）" autocomplete="off">
    </label>
    <span class="match-count" id="match-count"></span>
    <label class="toggle"><input id="err-only" type="checkbox"> 只看失败/警告</label>
    <label class="toggle"><input id="show-synthetic" type="checkbox"> 系统注入</label>
    <label class="toggle"><input id="only-highlighted" type="checkbox"> 只看有效</label>
    <button type="button" class="btn" id="expand-all">全部展开</button>
    <button type="button" class="btn" id="collapse-all">全部收起</button>
  </div>
  <div class="tool-filters">${toolChips(model)}</div>
</header>
<div class="layout">
  <nav class="outline" aria-label="轮次导航">
    <div class="outline-title">轮次</div>
    ${outline(model)}
  </nav>
  <main class="main">
    ${model.systemPrompt ? `<details class="system-prompt">
      <summary>系统提示词 <span class="dim">${model.systemPrompt.length} 字符</span></summary>
      <pre class="pre">${escapeHtml(clip(model.systemPrompt, options.maxChars).text)}</pre>
    </details>` : ''}
    ${model.turns.map((turn) => renderTurn(turn, { maxChars: options.maxChars, highlights })).join('\n')}
  </main>
</div>
<script>
(function () {
  var q = document.getElementById('q');
  var match = document.getElementById('match-count');
  var errOnly = document.getElementById('err-only');
  var synthetic = document.getElementById('show-synthetic');

  var items = Array.prototype.slice.call(document.querySelectorAll('.msg, .tool, .reasoning, .approval'));
  var steps = Array.prototype.slice.call(document.querySelectorAll('.step'));
  var turns = Array.prototype.slice.call(document.querySelectorAll('.turn'));
  var filterButtons = Array.prototype.slice.call(document.querySelectorAll('.tool-filter'));
  var activeTools = new Set(filterButtons.map(function (b) { return b.getAttribute('data-filter'); }));

  var onlyHighlighted = document.getElementById('only-highlighted');
  var highlightCount = document.getElementById('highlight-count');
  var sessionId = document.body.getAttribute('data-session-id') || '';
  var sessionSource = document.body.getAttribute('data-session-source') || 'dsh';
  var highlightEndpoint = document.body.getAttribute('data-highlight-endpoint') || '/session-trace/highlight';
  var served = location.protocol !== 'file:';
  var localHighlightKey = 'session-trace:highlights:' + sessionSource + ':' + sessionId;

  function localHighlights() {
    try { return new Set(JSON.parse(localStorage.getItem(localHighlightKey) || '[]')); } catch (_error) { return new Set(); }
  }

  function saveLocalHighlights(keys) {
    try { localStorage.setItem(localHighlightKey, JSON.stringify(keys)); } catch (_error) { /* file:// storage may be unavailable */ }
  }

  function refreshHighlightCount() {
    var count = turns.filter(function (turn) { return turn.classList.contains('is-highlighted'); }).length;
    highlightCount.textContent = '有效 ' + count;
  }

  function markTurn(turn, on) {
    turn.classList.toggle('is-highlighted', on);
    var button = turn.querySelector('.turn-mark');
    if (button) {
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? '★ 有效' : '☆ 标记有效';
    }
  }

  if (!served) {
    var saved = localHighlights();
    turns.forEach(function (turn) {
      var key = turn.getAttribute('data-turn-key');
      if (key !== null && saved.has(key)) markTurn(turn, true);
    });
  }
  refreshHighlightCount();

  turns.forEach(function (turn) {
    var button = turn.querySelector('.turn-mark');
    if (!button) return;
    button.addEventListener('click', function () {
      var on = !turn.classList.contains('is-highlighted');
      markTurn(turn, on);
      refreshHighlightCount();
      var key = button.getAttribute('data-turn-key');
      if (served && window.parent !== window) {
        // The sandboxed preview has an opaque origin, so it cannot call the
        // Host itself; the panel persists the toggle through its own fetch.
        window.parent.postMessage({ type: 'session-trace/highlight', source: sessionSource, id: sessionId, key: key, on: on }, '*');
      } else {
        var keys = localHighlights();
        if (on) keys.add(key); else keys.delete(key);
        saveLocalHighlights(Array.from(keys));
      }
      apply();
    });
  });

  onlyHighlighted.addEventListener('change', apply);

  function textOf(el) {
    return (el.textContent || '').toLowerCase();
  }

  function apply() {
    var term = (q.value || '').trim().toLowerCase();
    var errorsOnly = errOnly.checked;
    var shown = 0;
    items.forEach(function (item) {
      var visible = true;
      if (term && textOf(item).indexOf(term) === -1) visible = false;
      if (errorsOnly && !item.classList.contains('is-error') && !item.classList.contains('is-warn')) visible = false;
      if (item.classList.contains('synthetic') && !synthetic.checked) visible = false;
      if (item.classList.contains('tool')) {
        var tool = item.getAttribute('data-tool');
        if (!activeTools.has(tool)) visible = false;
      }
      item.style.display = visible ? '' : 'none';
      if (visible) shown += 1;
    });
    steps.forEach(function (step) {
      var visible = Array.prototype.some.call(step.querySelectorAll('.msg, .tool, .reasoning, .approval'), function (el) {
        return el.style.display !== 'none';
      });
      step.style.display = visible ? '' : 'none';
    });
    turns.forEach(function (turn) {
      var visible = Array.prototype.some.call(turn.querySelectorAll('.step'), function (s) { return s.style.display !== 'none'; });
      if (onlyHighlighted.checked && !turn.classList.contains('is-highlighted')) visible = false;
      turn.style.display = visible ? '' : 'none';
    });
    match.textContent = term || errorsOnly ? '匹配 ' + shown + ' 项' : '';
  }

  var viewChat = document.getElementById('view-chat');
  var viewLedger = document.getElementById('view-ledger');
  function setView(chat) {
    document.body.classList.toggle('chat', chat);
    viewChat.classList.toggle('active', chat);
    viewLedger.classList.toggle('active', !chat);
  }
  viewChat.addEventListener('click', function () { setView(true); });
  viewLedger.addEventListener('click', function () { setView(false); });

  q.addEventListener('input', apply);
  errOnly.addEventListener('change', apply);
  synthetic.addEventListener('change', function () {
    document.body.classList.toggle('show-synthetic', synthetic.checked);
    apply();
  });
  filterButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      var name = button.getAttribute('data-filter');
      if (activeTools.has(name)) { activeTools.delete(name); button.classList.remove('active'); button.classList.add('off'); }
      else { activeTools.add(name); button.classList.add('active'); button.classList.remove('off'); }
      apply();
    });
  });
  document.getElementById('expand-all').addEventListener('click', function () {
    document.querySelectorAll('details').forEach(function (d) { d.open = true; });
  });
  document.getElementById('collapse-all').addEventListener('click', function () {
    document.querySelectorAll('details').forEach(function (d) { d.open = false; });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === '/' && document.activeElement !== q) { event.preventDefault(); q.focus(); }
    if (event.key === 'Escape' && document.activeElement === q) { q.value = ''; q.blur(); apply(); }
  });

  var links = Array.prototype.slice.call(document.querySelectorAll('.outline-link'));
  // Keep the outline highlight on the turn currently at the top of the viewport.
  function syncActive() {
    var y = window.scrollY + 140;
    var current = 0;
    turns.forEach(function (turn, index) {
      if (turn.style.display === 'none') return;
      if (turn.offsetTop <= y) current = index;
    });
    links.forEach(function (link, index) { link.classList.toggle('active', index === current); });
  }
  // Instant in-page jump. Native hash scrolling is slow on very long pages and
  // can be blocked by embedded preview sandboxes, so scroll the section directly.
  links.forEach(function (link) {
    link.addEventListener('click', function (event) {
      var href = link.getAttribute('href');
      var target = href ? document.querySelector(href) : null;
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView({ block: 'start', behavior: 'auto' });
      syncActive();
      try { history.replaceState(null, '', href); } catch (error) { /* embedded viewers may refuse hash updates */ }
    });
  });
  window.addEventListener('scroll', syncActive, { passive: true });
  apply();
})();
</script>
</body>
</html>`
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(`render-trace — render a DSH session trajectory to HTML

  render-trace <session-id|dir|log> [--out <file>] [--open] [--max-chars N]
  render-trace --list [--limit N] [--json]

Reads $DSH_HOME/sessions (default ~/.dsh/sessions), v4 logs only.`)
    return
  }
  if (options.list) {
    const rows = listSessions().slice(0, options.limit).map(readSummary)
    if (options.json) {
      console.log(JSON.stringify(rows, null, 2))
      return
    }
    for (const row of rows) {
      const size = `${Math.round(row.size / 1024)} KB`
      console.log(`${row.id}`)
      console.log(`  ${fmtDateTime(row.updated)}  ${size.padStart(7)}  ${row.turns || 0} 轮  ${row.title || '（无标题）'}`)
      if (row.cwd) console.log(`  ${row.cwd}`)
      if (row.error) console.log(`  ! ${row.error}`)
    }
    return
  }

  if (!options.target) fail('give a session id (or --list)', 2)
  const resolved = resolveTarget(options.target)
  const raw = readFileSync(resolved.file)
  const compressed = raw.length >= 4 && readU32(raw, 0) === ZSTD_MAGIC
  const decoded = compressed
    ? decodeFrames(raw)
    : { text: raw.toString('utf8'), frames: 0, skipped: 0, truncatedTail: false }
  if (decoded.truncatedTail) console.error('render-trace: ignored an incomplete trailing frame (session still running?)')
  if (decoded.skipped) console.error(`render-trace: skipped ${decoded.skipped} undecodable frame(s)`)
  const records = parseRecords(decoded.text)
  if (records.length === 0) fail(`no records decoded from ${resolved.file}`)
  const model = buildModel(records, options.maxChars)
  if (!model.meta) fail('log has no session record; not a v4 session log', 2)

  const shortId = String(model.meta.id).replace(/^session-/, '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 8) || 'session'
  const out = options.out
    ? resolve(options.out)
    : resolve(process.cwd(), 'trajectories', `${shortId}-trajectory.html`)
  mkdirSync(dirname(out), { recursive: true })
  const html = buildHtml(model, options)
  writeFileSync(out, html, 'utf8')

  const summary = {
    sessionId: model.meta.id,
    title: model.title,
    path: out,
    turns: model.turns.length,
    steps: model.turns.reduce((sum, turn) => sum + turn.steps.length, 0),
    toolCalls: model.counts.toolCalls,
    errors: model.counts.errors,
    warnings: model.counts.warnings,
    records: model.counts.records,
    bytes: Buffer.byteLength(html),
  }
  if (options.json) {
    console.log(JSON.stringify(summary, null, 2))
  } else {
    console.log(`session: ${summary.sessionId}`)
    console.log(`title:   ${summary.title}`)
    console.log(`stats:   ${summary.turns} turns · ${summary.steps} steps · ${summary.toolCalls} tool calls · ${summary.errors} errors · ${summary.warnings} non-zero exits`)
    console.log(`html:    ${summary.path} (${Math.round(summary.bytes / 1024)} KB)`)
  }
  if (options.open) {
    try {
      const command = process.platform === 'darwin' ? 'open' : 'xdg-open'
      execFileSync(command, [out], { stdio: 'ignore' })
    } catch (error) {
      console.error(`render-trace: could not open the file automatically: ${error.message}`)
    }
  }
}

/* ------------------------------------------------------------------ */
/* Library API                                                         */
/* ------------------------------------------------------------------ */

/**
 * List the most recently updated v4 sessions with their summaries.
 * @param limit - maximum rows.
 * @returns session rows, newest first, each with title, cwd, turn count, and size.
 */
export function listRecentSessions(limit = 30) {
  return listSessions().slice(0, limit).map(readSummary)
}

/**
 * Render one session log into the standalone report.
 * @param target - session id, session directory, or log file.
 * @param options - optional `maxChars` per message or tool result (default 30000).
 * @returns the report HTML, its identity fields, and its counts.
 */
export function renderSessionReport(target, options = {}) {
  const maxChars = Math.max(1000, Number(options.maxChars) || DEFAULT_MAX_CHARS)
  const resolved = resolveTarget(target)
  const raw = readFileSync(resolved.file)
  const compressed = raw.length >= 4 && readU32(raw, 0) === ZSTD_MAGIC
  const decoded = compressed
    ? decodeFrames(raw)
    : { text: raw.toString('utf8'), frames: 0, skipped: 0, truncatedTail: false }
  const records = parseRecords(decoded.text)
  if (records.length === 0) fail(`no records decoded from ${resolved.file}`)
  const model = buildModel(records, maxChars)
  if (!model.meta) fail('log has no session record; not a v4 session log', 2)
  const html = buildHtml(model, { maxChars, source: 'dsh', highlights: options.highlights ?? new Set() })
  const sessionId = String(model.meta.id)
  return {
    sessionId,
    shortId: sessionId.replace(/^session-/, '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 8) || 'session',
    title: model.title,
    cwd: model.meta.cwd ?? '',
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
      truncatedTail: decoded.truncatedTail === true,
      skippedFrames: decoded.skipped ?? 0,
    },
  }
}

/* ------------------------------------------------------------------ */
/* Shared model and report renderer                                    */
/* ------------------------------------------------------------------ */

export { buildModel, buildHtml }

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

/** Run the CLI only when this file is the entry point, never when imported. */
const invokedDirectly = (() => {
  try {
    return process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  } catch (_error) {
    return false
  }
})()

if (invokedDirectly) {
  try {
    main()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`render-trace: ${message}`)
    process.exit(typeof error?.exitCode === 'number' ? error.exitCode : 1)
  }
}
