import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const home = mkdtempSync(join(tmpdir(), 'trace-routes-'))
process.env.DSH_HOME = home

const { apply } = await import('../index.js')

function mount(connection) {
  const routes = []
  apply({
    effect: (fn) => fn(),
    connection,
    webServer: {
      register: (route) => {
        routes.push(route)
        return () => {}
      },
    },
    workspaceRegistry: { list: () => [] },
  })
  return routes
}

test('the list route works when the connection service no longer exposes requestRejection', async () => {
  const routes = mount({})
  const listRoute = routes.find((route) => route.path === '/session-trace')
  assert.equal(listRoute.auth, 'required')
  assert.equal(typeof listRoute.resource, 'function')

  const response = await listRoute.resource(new Request('http://local/session-trace/list?limit=10&source=dsh'))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.ok, true)
  assert.deepEqual(body.sessions, [])
})

test('legacy DSH releases still get the manual browser-trust check', async () => {
  const routes = mount({ requestRejection: () => 403 })
  const listRoute = routes.find((route) => route.path === '/session-trace')
  const response = await listRoute.resource(new Request('http://local/session-trace/list?limit=10&source=dsh'))
  assert.equal(response.status, 403)
})

test('every registered route asks the current WebServer for authenticated admission', () => {
  const routes = mount({})
  assert.ok(routes.length > 0)
  for (const route of routes) assert.equal(route.auth, 'required', route.path)
})

test.after(() => rmSync(home, { recursive: true, force: true }))
