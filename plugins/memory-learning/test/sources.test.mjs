import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  listCodexSessions,
  listDshSessions,
  readCodexSession,
  readDshSession,
} from '../sources.js'

function withHome(prefix, build) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const previousDsh = process.env.DSH_HOME
  const previousCodex = process.env.CODEX_HOME
  process.env.DSH_HOME = join(root, 'dsh')
  process.env.CODEX_HOME = join(root, 'codex')
  try {
    return build(root)
  } finally {
    if (previousDsh === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDsh
    if (previousCodex === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previousCodex
    rmSync(root, { recursive: true, force: true })
  }
}

test('DSH reader keeps visible messages and locators, drops injected context', () => {
  withHome('ml-dsh-', () => {
    const directory = join(process.env.DSH_HOME, 'sessions', '--tmp-project--', 'session-test-0001')
    mkdirSync(directory, { recursive: true })
    const records = [
      { type: 'session', id: 'session-test-0001', version: 4, cwd: '/tmp/project', createdAt: 1 },
      { type: 'session/title', data: { title: '测试会话' } },
      { type: 'request/context', data: { provider: 'fake', model: 'fake-model' } },
      { type: 'turn/start', data: { turn: 1 } },
      {
        type: 'user/message',
        seq: 10,
        time: 2,
        data: { content: [{ type: 'text', text: '请修复 bug' }], source: { kind: 'user' } },
      },
      {
        type: 'user/message',
        seq: 11,
        time: 3,
        data: { content: [{ type: 'text', text: '<system-reminder>ignored' }], source: { kind: 'runtime-context' } },
      },
      {
        type: 'assistant/message',
        seq: 12,
        time: 4,
        data: { message: { content: [{ type: 'reasoning', text: 'thinking' }, { type: 'text', text: '已修复' }] } },
      },
    ]
    writeFileSync(join(directory, 'session.v4.jsonl'), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`)

    const rows = listDshSessions(10)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].id, 'session-test-0001')
    assert.equal(rows[0].title, '测试会话')
    assert.equal(rows[0].turns, 1)

    const session = readDshSession('session-test-0001')
    assert.equal(session.platform, 'dsh')
    assert.equal(session.title, '测试会话')
    assert.equal(session.cwd, '/tmp/project')
    assert.equal(session.route.provider, 'fake')
    assert.equal(session.status, 'complete')
    assert.deepEqual(session.messages.map((message) => [message.role, message.locator, message.text]), [
      ['user', 'seq 10', '请修复 bug'],
      ['assistant', 'seq 12', '已修复'],
    ])
    assert.equal(session.stats.synthetic, 1)
    assert.equal(session.range, 'seq 10–seq 12')
  })
})

test('Codex reader filters injected user context and dedupes mirrored messages', () => {
  withHome('ml-codex-', () => {
    const directory = join(process.env.CODEX_HOME, 'sessions', '2026', '01', '01')
    mkdirSync(directory, { recursive: true })
    const id = '11111111-1111-1111-1111-111111111111'
    const records = [
      {
        type: 'session_meta',
        payload: { session_id: id, id, cwd: '/tmp/codex-project', timestamp: '2026-01-01T00:00:00Z' },
      },
      { type: 'event_msg', payload: { type: 'task_started' } },
      {
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: '<environment_context>\n  <cwd>/tmp/codex-project</cwd>\n</environment_context>' }],
        },
      },
      {
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '实现功能' }] },
      },
      {
        type: 'response_item',
        payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已完成' }] },
      },
      { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: '实现功能' }] } } },
    ]
    writeFileSync(
      join(directory, `rollout-2026-01-01T00-00-00-${id}.jsonl`),
      `${records.map((record) => JSON.stringify(record)).join('\n')}\n`,
    )

    const rows = listCodexSessions(10)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].id, id)
    assert.equal(rows[0].title, '实现功能')
    assert.equal(rows[0].turns, 1)

    const session = readCodexSession(id)
    assert.equal(session.platform, 'codex')
    assert.equal(session.title, '实现功能')
    assert.equal(session.cwd, '/tmp/codex-project')
    assert.equal(session.status, 'complete')
    assert.deepEqual(session.messages.map((message) => [message.role, message.locator, message.text]), [
      ['user', 'L4', '实现功能'],
      ['assistant', 'L5', '已完成'],
    ])
    assert.equal(session.stats.synthetic, 1)
  })
})

test('Codex reader keeps the request inside a file-mention wrapper', () => {
  withHome('ml-codex-files-', () => {
    const directory = join(process.env.CODEX_HOME, 'sessions', '2026', '01', '02')
    mkdirSync(directory, { recursive: true })
    const id = '22222222-2222-2222-2222-222222222222'
    const records = [
      {
        type: 'session_meta',
        payload: { session_id: id, id, cwd: '/tmp/codex-project', timestamp: '2026-01-02T00:00:00Z' },
      },
      { type: 'event_msg', payload: { type: 'task_started' } },
      {
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: '# Files mentioned by the user:\n\n## a.png: /tmp/a.png\n\n## My request:\n修复报告格式',
            },
            { type: 'input_text', text: '<image name=[Image #1] path="/tmp/a.png">' },
            { type: 'input_image' },
            { type: 'input_text', text: '</image>' },
          ],
        },
      },
      {
        type: 'response_item',
        payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已修复' }] },
      },
    ]
    writeFileSync(
      join(directory, `rollout-2026-01-02T00-00-00-${id}.jsonl`),
      `${records.map((record) => JSON.stringify(record)).join('\n')}\n`,
    )

    const rows = listCodexSessions(10)
    assert.equal(rows[0].title, '修复报告格式')

    const session = readCodexSession(id)
    assert.deepEqual(session.messages.map((message) => [message.role, message.text]), [
      ['user', '修复报告格式'],
      ['assistant', '已修复'],
    ])
    assert.equal(session.stats.synthetic, 0)
  })
})
