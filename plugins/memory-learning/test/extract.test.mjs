import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildPrompt,
  buildReportData,
  extractLearning,
  parseJsonObject,
  resolveRoute,
} from '../extract.js'
import { renderReport } from '../report.js'
import { normalizeConfig } from '../index.js'

function sampleSession(overrides = {}) {
  return {
    platform: 'dsh',
    id: 'session-test-0001',
    title: '示例会话',
    cwd: '/tmp/project',
    range: 'seq 1–4',
    status: 'complete',
    notes: [],
    stats: { messages: 4 },
    messages: [
      { role: 'user', text: '请修复 bug', locator: 'seq 1', time: 1, turn: 1 },
      { role: 'assistant', text: '已修复', locator: 'seq 2', time: 2, turn: 1 },
      { role: 'user', text: '补一个测试', locator: 'seq 3', time: 3, turn: 1 },
      { role: 'assistant', text: '测试已通过', locator: 'seq 4', time: 4, turn: 1 },
    ],
    ...overrides,
  }
}

function sampleContext(session) {
  return {
    sessions: [session],
    references: { sections: [], files: [{ label: 'design.md · /tmp/project', detail: '已读取 120 字符' }] },
    prompt: {
      chars: 1234,
      fitted: [{ truncated: false, included: 4, total: 4 }],
      truncatedSessions: 0,
    },
    route: { provider: 'fake', model: 'fake-model' },
  }
}

test('buildPrompt includes locators and a head/tail gap when truncated', () => {
  const messages = Array.from({ length: 12 }, (_value, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    text: `第 ${index + 1} 条消息 ${'内容'.repeat(400)}`,
    locator: `seq ${index + 1}`,
    turn: 1,
  }))
  const session = sampleSession({
    id: 'session-long-0001',
    title: '长会话',
    range: 'seq 1–12',
    stats: { messages: 12 },
    messages,
  })
  const prompt = buildPrompt([session], { maxInputChars: 9000, maxMessageChars: 5000 }, { sections: [], files: [] })
  assert.match(prompt.user, /\[seq 1\] 用户：/)
  assert.match(prompt.user, /\[\.\.\. 中间省略 \d+ 条消息 \.\.\.\]/)
  assert.equal(prompt.fitted[0].truncated, true)
  assert.equal(prompt.fitted[0].total, 12)
  assert.ok(prompt.fitted[0].included < 12)
})

test('buildReportData normalizes statuses and maps category/entry updates to experience ids', () => {
  const raw = {
    subtitle: '测试报告',
    lead: '最重要的结论',
    summary: ['面向下一轮的结论'],
    categories: {
      code: {
        target: '',
        entries: [{ title: '<script>alert(1)</script>', status: 'confirmed', stage: '实现', trigger: '改代码', action: '先写测试', application: 'src/a.js', done: '测试通过', reason: '避免回归', evidence: 'dsh seq 1', scope: '所有项目' }],
      },
      doc: { entries: [] },
      test: { entries: [] },
      domain: {
        entries: [{ title: '领域规则', status: 'pending', stage: '设计', trigger: '建模', action: '保留口径', application: 'design.md', done: '评审通过', reason: '项目约定', evidence: 'dsh seq 3', scope: '本项目' }],
      },
    },
    updates: [
      { category: 'code', entry: 1, target: 'karpathy-guidelines/SKILL.md', action: 'add', text: '新增规则' },
      { category: 'code', entry: 9, action: 'add', text: '指向不存在的经验' },
      { experience: 'K1', action: 'update', text: '修订领域规则' },
    ],
    covered: '无',
    pending: ['待核实事项'],
    limits: '模型给出的限制',
  }
  const session = sampleSession()
  const report = buildReportData(raw, sampleContext(session))

  assert.equal(report.categories.code.entries[0].status, '已确认')
  assert.equal(report.categories.code.target, 'karpathy-guidelines/SKILL.md')
  assert.equal(report.categories.domain.entries[0].status, '待验证')
  assert.deepEqual(report.updates.map((update) => [update.experience, update.action]), [
    ['C1', 'add'],
    ['K1', 'update'],
  ])
  assert.equal(report.files.length, 1)
  assert.match(report.metadata.join(' '), /会话 1 个/)
  assert.match(report.limits, /模型给出的限制/)
})

test('renderReport emits the shared layout, numbering, badges, and escaped text', () => {
  const raw = {
    subtitle: '测试报告',
    lead: '最重要的结论',
    summary: ['面向下一轮的结论'],
    categories: {
      code: {
        target: '',
        entries: [{ title: '<script>alert(1)</script>', status: '已确认', stage: '实现', trigger: '改代码', action: '先写测试', application: '`src/a.js`', done: '测试通过', reason: '避免回归', evidence: 'dsh seq 1', scope: '所有项目' }],
      },
      doc: { entries: [] },
      test: { entries: [] },
      domain: {
        entries: [{ title: '领域规则', status: '待验证', stage: '设计', trigger: '建模', action: '保留口径', application: 'design.md', done: '评审通过', reason: '项目约定', evidence: 'dsh seq 3', scope: '本项目' }],
      },
    },
    updates: [
      { category: 'code', entry: 1, target: 'karpathy-guidelines/SKILL.md', action: 'add', text: '新增规则' },
      { experience: 'K1', action: 'update', text: '修订领域规则' },
    ],
    covered: 'C1 已被覆盖',
    pending: ['待核实事项'],
    limits: '模型给出的限制',
  }
  const report = buildReportData(raw, sampleContext(sampleSession()))
  const html = renderReport(report)

  assert.match(html, /<title>Session Learning Report<\/title>/)
  assert.match(html, /id="C1"/)
  assert.match(html, /id="K1"/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/)
  assert.match(html, /<code>src\/a\.js<\/code>/)
  assert.match(html, /badge-add/)
  assert.match(html, /badge-update/)
  assert.match(html, /已确认/)
  assert.match(html, /待验证/)
  assert.match(html, /已覆盖：/)
  assert.match(html, /design\.md · \/tmp\/project/)
  assert.match(html, /生成时间/)
})

test('parseJsonObject tolerates a fenced object and rejects prose without one', () => {
  assert.deepEqual(parseJsonObject('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(parseJsonObject('前缀 {"a":2} 后缀'), { a: 2 })
  assert.throws(() => parseJsonObject('没有 JSON'), /JSON/)
})

test('resolveRoute prefers explicit config, then the agent default model', async () => {
  const explicit = await resolveRoute({ get: () => undefined }, [], {
    provider: 'p', model: 'm', reasoningEffort: '',
  })
  assert.deepEqual(explicit, { provider: 'p', model: 'm' })

  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'default-p', model: 'default-m', reasoningEffort: 'high' }) }
      return undefined
    },
  }
  const automatic = await resolveRoute(ctx, [], { provider: '', model: '', reasoningEffort: '' })
  assert.deepEqual(automatic, { provider: 'default-p', model: 'default-m' })

  const explicitEffort = await resolveRoute(ctx, [], { provider: '', model: '', reasoningEffort: 'high' })
  assert.deepEqual(explicitEffort, { provider: 'default-p', model: 'default-m', reasoningEffort: 'high' })
  const configured = await resolveRoute(ctx, [], { provider: 'p', model: 'm', reasoningEffort: 'high' })
  assert.deepEqual(configured, { provider: 'p', model: 'm', reasoningEffort: 'high' })
})

test('normalizeConfig clamps numeric bounds and trims strings', () => {
  const config = normalizeConfig({ provider: ' p ', model: ' m ', maxSessions: 99, maxInputChars: 'bad' })
  assert.equal(config.provider, 'p')
  assert.equal(config.model, 'm')
  assert.equal(config.maxSessions, 20)
  assert.equal(config.maxInputChars, 80000)
  assert.equal(config.timeoutMs, 240000)
  assert.equal(config.maxOutputTokens, 16000)
})

test('extractLearning runs the bounded prompt through the model and returns report data', async () => {
  const payload = {
    subtitle: '测试报告',
    lead: '结论',
    summary: ['结论'],
    categories: {
      code: { entries: [{ title: '规则一', status: '已确认', evidence: 'dsh seq 1' }] },
      doc: { entries: [] },
      test: { entries: [] },
      domain: { entries: [] },
    },
    updates: [{ category: 'code', entry: 1, action: 'add', text: '新增规则' }],
  }
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake', model: 'fake-model' }) }
      if (name === 'llm') {
        return {
          prepareCall: async (config, _signal, configure) => {
            const controls = configure === undefined
              ? { ...config }
              : configure({ ...config }, {
                provider: 'fake',
                id: 'fake-model',
                name: 'fake-model',
                reasoning: { efforts: [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'high' },
              })
            const resolved = { ...config, ...controls }
            return {
              config: resolved,
              stream: async function* (options) {
                if (options.provider !== resolved.provider
                  || options.model !== resolved.model
                  || options.maxTokens !== resolved.maxTokens
                  || options.temperature !== resolved.temperature
                  || options.reasoningEffort !== resolved.reasoningEffort) {
                  throw new Error('prepared LLM call config changed before adapter dispatch')
                }
                if (options.reasoningEffort !== 'low') {
                  throw new Error(`expected low reasoning effort, got ${String(options.reasoningEffort)}`)
                }
                yield { type: 'text-delta', text: JSON.stringify(payload) }
                yield { type: 'finish', reason: { kind: 'stop' } }
              },
            }
          },
        }
      }
      return undefined
    },
  }
  const { report, route, prompt } = await extractLearning(
    ctx,
    [sampleSession()],
    {
      provider: '',
      model: '',
      reasoningEffort: '',
      maxInputChars: 20000,
      maxMessageChars: 4000,
      maxOutputTokens: 1000,
      timeoutMs: 30000,
    },
    { sections: [], files: [] },
  )
  assert.equal(route.provider, 'fake')
  assert.equal(report.categories.code.entries.length, 1)
  assert.equal(report.updates[0].experience, 'C1')
  assert.match(prompt.user, /请修复 bug/)
})

test('buildReportData keeps update references aligned when an empty entry is dropped', () => {
  const raw = {
    categories: {
      code: { entries: [{}, { title: '有效规则', status: '已确认' }] },
      doc: { entries: [] },
      test: { entries: [] },
      domain: { entries: [] },
    },
    updates: [{ category: 'code', entry: 2, action: 'add', text: '新增规则' }],
  }
  const report = buildReportData(raw, sampleContext(sampleSession()))
  assert.equal(report.categories.code.entries.length, 1)
  assert.equal(report.categories.code.entries[0].title, '有效规则')
  assert.equal(report.updates[0].experience, 'C1')
})

test('buildPrompt and buildReportData scope the report to the selected project', () => {
  const session = sampleSession()
  const project = { root: '/tmp/project', name: 'project' }
  const prompt = buildPrompt([session], { maxInputChars: 40000, maxMessageChars: 4000 }, { sections: [], files: [] }, project)
  assert.match(prompt.user, /本次学习项目：project/)
  assert.match(prompt.user, /domain 类经验只针对该项目/)

  const raw = {
    categories: {
      code: { entries: [] },
      doc: { entries: [] },
      test: { entries: [] },
      domain: { entries: [{ title: '项目规则', status: '已确认', evidence: 'dsh seq 1' }] },
    },
  }
  const context = sampleContext(session)
  context.project = project
  const report = buildReportData(raw, context)
  assert.equal(report.subtitle, 'project · 1 个会话')
  assert.equal(report.categories.domain.target, '项目 project 的 design.md / dev.md')
  assert.match(report.metadata.join(' '), /项目 project/)
})
