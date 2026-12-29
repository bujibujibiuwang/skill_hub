/**
 * Persistent turn highlights for the session-trace plugin.
 *
 * A highlight marks one turn the user considers effective. The store is a
 * single JSON file under the DSH home, keyed by source and session id, so
 * regenerated reports keep the marks and shared files can carry them.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/** Absolute path of the highlight store. */
export function highlightsFile() {
  return join(dshHome(), 'session-trace', 'highlights.json')
}

/** The stable store key for one session. */
export function storeKey(source, id) {
  return `${source}:${id}`
}

/** The stable key of one turn inside a report. */
export function turnKey(turn) {
  return `${turn.turn}@${turn.startTime ?? ''}`
}

function readStore() {
  try {
    const parsed = JSON.parse(readFileSync(highlightsFile(), 'utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch (_error) {
    return {}
  }
}

function writeStore(store) {
  const file = highlightsFile()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`)
}

/** Highlighted turn keys of one session. */
export function loadHighlights(source, id) {
  const entry = readStore()[storeKey(source, id)]
  return new Set(Array.isArray(entry) ? entry.filter((key) => typeof key === 'string') : [])
}

/**
 * Toggle one turn highlight and persist it.
 * @returns all highlighted keys of the session, sorted.
 */
export function setHighlight(source, id, key, on) {
  const store = readStore()
  const name = storeKey(source, id)
  const keys = new Set(Array.isArray(store[name]) ? store[name] : [])
  if (on) keys.add(key)
  else keys.delete(key)
  store[name] = [...keys].sort()
  writeStore(store)
  return store[name]
}

/** Absolute path of the session-mark store. */
export function sessionHighlightsFile() {
  return join(dshHome(), 'session-trace', 'session-highlights.json')
}

function readSessionStore() {
  try {
    const parsed = JSON.parse(readFileSync(sessionHighlightsFile(), 'utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch (_error) {
    return {}
  }
}

function writeSessionStore(store) {
  const file = sessionHighlightsFile()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`)
}

/** Every marked session key, for one list pass. */
export function loadSessionMarks() {
  return readSessionStore()
}

/** Whether one session is marked. */
export function isSessionMarked(source, id) {
  return readSessionStore()[storeKey(source, id)] === true
}

/**
 * Toggle one session mark and persist it.
 * @returns the new marked state.
 */
export function setSessionMark(source, id, on) {
  const store = readSessionStore()
  const name = storeKey(source, id)
  if (on) store[name] = true
  else delete store[name]
  writeSessionStore(store)
  return on === true
}
