import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'trace-highlights-'))
process.env.DSH_HOME = home

const { isSessionMarked, loadHighlights, setHighlight, setSessionMark } = await import('../highlights.js')
const { buildHtml } = await import('../trace-render.js')
const { apply } = await import('../index.js')

const model = () => ({
  meta: { id: 'session-test' },
  settings: {},
  title: 'demo',
  route: null,
  systemPrompt: '',
  turns: [
    {
      turn: 1,
      startTime: 1000,
      endTime: 2000,
      reason: null,
      steps: [{ turn: 1, step: 1, startTime: 1000, endTime: 2000, items: [{ kind: 'user', text: 'hello', time: 1000 }] }],
    },
  ],
  counts: { records: 1, synthetic: 0, toolCalls: 0, errors: 0, warnings: 0 },
  startTime: 1000,
  endTime: 2000,
})

function host() {
  const routes = []
  apply({
    effect: (fn) => fn(),
    connection: { requestRejection: () => undefined },
    webServer: { register: (route) => { routes.push(route); return () => {} } },
    workspaceRegistry: { list: () => [] },
  })
  return routes
}

function post(handler, base, payload) {
  const url = new URL(base, 'http://local')
  for (const [key, value] of Object.entries(payload)) url.searchParams.set(key, String(value))
  const request = { method: 'POST', url: `${url.pathname}${url.search}` }
  return new Promise((resolve) => {
    const res = {
      statusCode: 0,
      payload: '',
      writeHead(code) { this.statusCode = code },
      end(text) { this.payload = text; resolve({ status: this.statusCode, payload: text }) },
    }
    handler(request, res)
  })
}

test('the turn store toggles highlights per session', () => {
  assert.deepEqual([...loadHighlights('dsh', 's1')], [])
  setHighlight('dsh', 's1', '1@100', true)
  setHighlight('dsh', 's1', '2@200', true)
  assert.deepEqual([...loadHighlights('dsh', 's1')], ['1@100', '2@200'])
  setHighlight('dsh', 's1', '1@100', false)
  assert.deepEqual([...loadHighlights('dsh', 's1')], ['2@200'])
  assert.deepEqual([...loadHighlights('dsh', 's2')], [])
  assert.deepEqual([...loadHighlights('codex', 's1')], [])
})

test('the session mark store is per source and session', () => {
  assert.equal(isSessionMarked('dsh', 's1'), false)
  setSessionMark('dsh', 's1', true)
  assert.equal(isSessionMarked('dsh', 's1'), true)
  assert.equal(isSessionMarked('codex', 's1'), false)
  setSessionMark('dsh', 's1', false)
  assert.equal(isSessionMarked('dsh', 's1'), false)
})

test('buildHtml marks a highlighted turn and renders the toggle UI', () => {
  const html = buildHtml(model(), { maxChars: 1000, source: 'dsh', highlights: new Set(['1@1000']) })
  assert.match(html, /class="turn is-highlighted"/)
  assert.match(html, /data-turn-key="1@1000"/)
  assert.match(html, /aria-pressed="true"/)
  assert.match(html, /★ 有效/)
  assert.match(html, /id="only-highlighted"/)
  assert.match(html, /id="highlight-count"/)
  assert.match(html, /data-session-id="session-test"/)
  assert.match(html, /data-session-source="dsh"/)
  assert.match(html, /data-highlight-endpoint="\/session-trace\/highlight"/)
})

test('buildHtml shows the session mark chip only when marked', () => {
  assert.match(buildHtml(model(), { maxChars: 100, sessionMarked: true }), /★ 有效会话/)
  assert.doesNotMatch(buildHtml(model(), { maxChars: 100 }), /★ 有效会话/)
})

test('an unmarked turn renders the idle button', () => {
  const html = buildHtml(model(), { maxChars: 100, source: 'codex', highlights: new Set() })
  assert.match(html, /☆ 标记有效/)
  assert.doesNotMatch(html, /class="turn is-highlighted"/)
  assert.match(html, /data-session-source="codex"/)
})

test('the host highlight route toggles and persists one turn', async () => {
  const routes = host()
  const handler = routes.find((route) => route.path === '/session-trace/highlight').handler
  const response = await post(handler, '/session-trace/highlight', { source: 'dsh', id: 'session-test', key: '1@1000', on: true })
  assert.equal(response.status, 200)
  assert.match(response.payload, /"ok":true/)
  assert.deepEqual([...loadHighlights('dsh', 'session-test')], ['1@1000'])
})

test('the host mark-session route toggles a session mark', async () => {
  const routes = host()
  const handler = routes.find((route) => route.path === '/session-trace/mark-session').handler
  const response = await post(handler, '/session-trace/mark-session', { source: 'dsh', id: 'session-test', on: true })
  assert.equal(response.status, 200)
  assert.match(response.payload, /"marked":true/)
  assert.equal(isSessionMarked('dsh', 'session-test'), true)
})

test.after(() => rmSync(home, { recursive: true, force: true }))
