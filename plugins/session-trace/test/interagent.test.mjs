import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildHtml, buildModel } from '../trace-render.js'

function recordsFor(message) {
  return [
    { type: 'session', id: 'session-interagent' },
    { type: 'turn/start', time: 1000, data: { turn: 1 } },
    { type: 'step/start', time: 1001, data: { turn: 1, step: 1 } },
    { type: 'user/message', time: 1002, data: message },
  ]
}

function firstItems(message) {
  const model = buildModel(recordsFor(message), 30000)
  return { model, items: model.turns[0].steps[0].items }
}

test('a DSH subagent close notice renders as an agent bubble with the closing message', () => {
  const summary = 'Background subagent reviewer finished and will do no further work unless you send it more.'
  const { model, items } = firstItems({
    id: 'u1',
    role: 'user',
    source: {
      kind: 'subagent-settled',
      form: 'notice',
      summary,
      stopReason: 'completed',
      senderSessionId: 'child-session',
    },
    content: [
      { type: 'text', text: summary },
      { type: 'text', text: 'Its closing message:' },
      { type: 'text', text: '## Verdict\n\nPASS_WITH_WARNINGS' },
    ],
  })

  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'agent')
  assert.equal(items[0].name, 'reviewer')
  assert.equal(items[0].label, '完成')
  assert.equal(items[0].text, '## Verdict\n\nPASS_WITH_WARNINGS')
  assert.equal(model.counts.synthetic, 0)

  const html = buildHtml(model, { maxChars: 1000, source: 'dsh', highlights: new Set() })
  assert.match(html, /class="msg agent"/)
  assert.match(html, /PASS_WITH_WARNINGS/)
  assert.doesNotMatch(html, /Its closing message:/)
})

test('a DSH agent-message from the parent renders from the lead agent', () => {
  const { items } = firstItems({
    id: 'u2',
    role: 'user',
    source: { kind: 'agent-message', form: 'relay', senderSessionId: 'parent-session' },
    content: [
      { type: 'text', text: 'Agent lead sent a message: ' },
      { type: 'text', text: 'Focused review; do not edit.' },
    ],
  })

  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'agent')
  assert.equal(items[0].name, 'lead')
  assert.equal(items[0].text, 'Focused review; do not edit.')
})

test('DSH injected context is still marked synthetic and hidden', () => {
  const { model, items } = firstItems({
    id: 'u3',
    role: 'user',
    source: { kind: 'runtime-context' },
    content: [{ type: 'text', text: 'Current working directory: /tmp' }],
  })

  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'user')
  assert.equal(items[0].synthetic, true)
  assert.equal(model.counts.synthetic, 1)

  const html = buildHtml(model, { maxChars: 1000, source: 'dsh', highlights: new Set() })
  assert.match(html, /class="msg user synthetic"/)
})
