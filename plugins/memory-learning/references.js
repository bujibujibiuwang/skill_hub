/**
 * Read-only context files for a learning run.
 *
 * The report's "建议更新" section is only useful if the learner can see what
 * already exists. This module reads the project's design/dev notes and the
 * three global guideline skills when present, then hands them to the model as
 * reference material. Nothing here writes or changes a file.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const PROJECT_FILE_CHARS = 6000
const GUIDELINE_FILE_CHARS = 3000
const MAX_PROJECT_FILES = 8
const MAX_SECTIONS = 12

const GUIDELINES = [
  { slug: 'karpathy-guidelines', label: 'karpathy-guidelines/SKILL.md' },
  { slug: 'doc-zoey-guidelines', label: 'doc-zoey-guidelines/SKILL.md' },
  { slug: 'test-zoey-guidelines', label: 'test-zoey-guidelines/SKILL.md' },
]

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function codexHome() {
  return process.env.CODEX_HOME || join(homedir(), '.codex')
}

/** Read a UTF-8 file up to `limit` characters; returns undefined when unreadable. */
function readClipped(path, limit) {
  try {
    if (!statSync(path).isFile()) return undefined
    const text = readFileSync(path, 'utf8')
    return { text: text.slice(0, limit), truncated: text.length > limit, chars: Math.min(text.length, limit) }
  } catch (_error) {
    return undefined
  }
}

/** Locate one global guideline skill across the supported skill roots. */
function guidelinePath(slug) {
  const roots = [join(dshHome(), 'skills'), join(codexHome(), 'skills')]
  for (const root of roots) {
    const path = join(root, slug, 'SKILL.md')
    if (existsSync(path)) return path
  }
  return undefined
}

/**
 * Collect the reference files a learning run should see.
 * @param sessions - the selected session evidence records.
 * @param project - the explicitly selected `{ root, name }`, when present.
 * @returns `{ sections, files }` for the prompt and the report's file table.
 */
export function loadReferenceFiles(sessions, project) {
  const sections = []
  const files = []
  const seenLabels = new Set()

  const add = (label, path, limit) => {
    if (seenLabels.has(label)) return
    const content = readClipped(path, limit)
    if (content === undefined) return
    seenLabels.add(label)
    sections.push({ label, text: content.text, truncated: content.truncated })
    files.push({
      label,
      detail: `已读取 ${content.chars} 字符${content.truncated ? '（已截断）' : ''}，用于检查重复与冲突`,
    })
  }

  const targets = []
  if (project !== undefined && typeof project.root === 'string' && project.root !== '') {
    targets.push({ cwd: project.root, prefix: `项目文件 · ${project.name}` })
  }
  const cwds = [...new Set(sessions.map((session) => session.cwd).filter((cwd) => typeof cwd === 'string' && cwd !== ''))]
  for (const cwd of cwds) {
    if (project !== undefined && cwd === project.root) continue
    targets.push({ cwd, prefix: '项目文件' })
  }

  let projectFiles = 0
  for (const target of targets) {
    for (const name of ['design.md', 'dev.md']) {
      if (projectFiles >= MAX_PROJECT_FILES || sections.length >= MAX_SECTIONS) break
      const path = join(target.cwd, name)
      if (!existsSync(path)) continue
      add(`${target.prefix} · ${name} · ${target.cwd}`, path, PROJECT_FILE_CHARS)
      projectFiles += 1
    }
  }

  for (const guideline of GUIDELINES) {
    if (sections.length >= MAX_SECTIONS) break
    const path = guidelinePath(guideline.slug)
    if (path !== undefined) add(`全局准则 · ${guideline.label}`, path, GUIDELINE_FILE_CHARS)
  }

  return { sections, files }
}
