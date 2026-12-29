import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  resolveProjectRoot,
  resolveReportFile,
  uniqueReportPath,
  uniqueSaveAsPath,
  writeDirectories,
} from '../index.js'

function withTemp(prefix, build) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const previousDsh = process.env.DSH_HOME
  process.env.DSH_HOME = join(root, 'dsh')
  mkdirSync(process.env.DSH_HOME, { recursive: true })
  try {
    return build(root)
  } finally {
    if (previousDsh === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDsh
    rmSync(root, { recursive: true, force: true })
  }
}

function fakeContext(workspaces) {
  return { workspaceRegistry: { list: () => workspaces.map((path) => ({ path })) } }
}

test('writeDirectories writes to the selected project and resolveProjectRoot maps a nested cwd', () => {
  withTemp('ml-write-', (root) => {
    const workspace = join(root, 'ws')
    const nested = join(workspace, 'packages', 'app')
    mkdirSync(nested, { recursive: true })
    const home = realpathSync(process.env.DSH_HOME)

    const plain = writeDirectories(fakeContext([workspace]), workspace)
    assert.equal(plain[0], join(realpathSync(workspace), 'memories'))
    assert.equal(plain.at(-1), join(home, 'memories'))

    const outside = writeDirectories(fakeContext([workspace]), join(root, 'elsewhere'))
    assert.deepEqual(outside, [join(home, 'memories')])

    // A nested registered workspace is the longest ancestor and wins.
    const both = writeDirectories(fakeContext([workspace, nested]), nested)
    assert.equal(both[0], join(realpathSync(nested), 'memories'))

    // A symlinked project root resolves to the real workspace.
    const link = join(root, 'link')
    symlinkSync(workspace, link)
    const linked = writeDirectories(fakeContext([workspace]), link)
    assert.equal(linked[0], join(realpathSync(workspace), 'memories'))

    // resolveProjectRoot maps a subdirectory cwd to its workspace and keeps a
    // cwd outside every workspace as its own project.
    assert.deepEqual(resolveProjectRoot(fakeContext([workspace]), nested), {
      root: realpathSync(workspace),
      name: 'ws',
    })
    const outsideDir = join(root, 'elsewhere')
    mkdirSync(outsideDir)
    assert.deepEqual(resolveProjectRoot(fakeContext([workspace]), outsideDir), {
      root: realpathSync(outsideDir),
      name: 'elsewhere',
    })
    assert.deepEqual(resolveProjectRoot(fakeContext([workspace]), ''), { root: '', name: '' })
  })
})

test('uniqueReportPath and uniqueSaveAsPath never overwrite an existing report', () => {
  withTemp('ml-name-', (root) => {
    const directory = join(root, 'out')
    mkdirSync(directory)
    writeFileSync(join(directory, 'Session Learning Report.html'), 'one')
    writeFileSync(join(directory, 'Session Learning Report 2.html'), 'two')
    assert.equal(uniqueReportPath(directory), join(directory, 'Session Learning Report 3.html'))
    assert.equal(uniqueSaveAsPath(directory, 'Session Learning Report.html'), join(directory, 'Session Learning Report 3.html'))
  })
})

test('resolveReportFile confines preview/open to allowed or picked directories', () => {
  withTemp('ml-resolve-', (root) => {
    const workspace = join(root, 'ws')
    const memories = join(workspace, 'memories')
    mkdirSync(memories, { recursive: true })
    const file = join(memories, 'Session Learning Report.html')
    writeFileSync(file, '<html></html>')
    const ctx = fakeContext([workspace])

    assert.equal(resolveReportFile(ctx, file, new Set()), realpathSync(file))
    assert.throws(() => resolveReportFile(ctx, join(memories, 'notes.html'), new Set()), /not a memory-learning report file/)

    const outside = join(root, 'outside')
    mkdirSync(outside)
    const outsideFile = join(outside, 'Session Learning Report.html')
    writeFileSync(outsideFile, '<html></html>')
    assert.throws(() => resolveReportFile(ctx, outsideFile, new Set()), /outside the allowed directories/)
    assert.equal(resolveReportFile(ctx, outsideFile, new Set([realpathSync(outside)])), realpathSync(outsideFile))
  })
})
