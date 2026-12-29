/**
 * Standalone HTML renderer for the Session Learning Report.
 *
 * This is a JavaScript port of the `session-context-learner` skill's
 * `scripts/render_report.py` and its `assets/report.html` template. The data
 * contract is unchanged, so a report rendered here and one rendered by the
 * skill share the same layout, categories, numbering, and status language.
 */
import { readFileSync } from 'node:fs'

const TEMPLATE = readFileSync(new URL('./report-template.html', import.meta.url), 'utf8')

const CATEGORIES = {
  code: ['C', '编码原则', '原则类'],
  doc: ['D', '文档维护', '原则类'],
  test: ['T', '验证与审查', '原则类'],
  domain: ['K', '领域知识', '领域类'],
}

const STATUSES = {
  已确认: 'ok',
  待验证: 'warn',
  '已确认（部分）': 'warn',
  冲突待确认: 'risk',
  已覆盖: 'covered',
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char])
}

/** Escape user text; support inline code and explicit line breaks. */
function inline(value) {
  const parts = String(value ?? '').split(/`([^`\n]+)`/)
  return parts
    .map((part, index) => (index % 2 === 1
      ? `<code>${escapeHtml(part)}</code>`
      : escapeHtml(part).replace(/\n/g, '<br>')))
    .join('')
}

function items(values, empty) {
  const list = Array.isArray(values) && values.length > 0 ? values : [empty]
  return list.map((value) => `<li>${inline(value)}</li>`).join('')
}

function table(caption, headings, rows, cssClass = '') {
  const header = headings.map((heading) => `<th scope="col">${escapeHtml(heading)}</th>`).join('')
  return `<div class="table-wrap"><table class="${cssClass}"><caption>${escapeHtml(caption)}</caption>`
    + `<thead><tr>${header}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
}

function row(...cells) {
  return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`
}

function experience(entry, identifier) {
  const status = STATUSES[entry.status] !== undefined ? entry.status : '待验证'
  return `<tr id="${identifier}"><td class="id">${identifier}<small>${inline(entry.topic)}</small>`
    + `<div class="exp-title">${inline(entry.title)}</div></td>`
    + `<td><strong>${inline(entry.stage)}</strong><br>触发：${inline(entry.trigger)}</td>`
    + `<td>${inline(entry.action)}<br>落点：${inline(entry.application)}</td>`
    + `<td>${inline(entry.done)}</td>`
    + `<td><span class="pill ${STATUSES[status]}">${escapeHtml(status)}</span>`
    + `<span class="evid"><b>理由：</b>${inline(entry.reason)}</span>`
    + `<span class="evid"><b>证据：</b>${inline(entry.evidence)}</span>`
    + `<span class="scope">适用范围：${inline(entry.scope)}</span></td></tr>`
}

function renderTemplate(values) {
  return TEMPLATE.replace(/\$([a-z_][a-z0-9_]*)/gi, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(values, key)) return values[key]
    throw new Error(`report template placeholder is missing: $${key}`)
  })
}

/**
 * Render one report data object into the standalone HTML page.
 * @param report - the renderer contract produced by `buildReportData()`.
 * @returns the complete HTML document.
 */
export function renderReport(report) {
  const groups = report.categories !== null && typeof report.categories === 'object' ? report.categories : {}
  const navigation = ['<a href="#summary">摘要</a>']
  const cards = []
  const overview = []
  const sections = []
  const entryIds = new Set()

  for (const [name, [prefix, label, groupLabel]] of Object.entries(CATEGORIES)) {
    const group = groups[name] !== null && typeof groups[name] === 'object' ? groups[name] : {}
    const entries = Array.isArray(group.entries) ? group.entries : []
    const count = entries.length
    const target = inline(group.target)
    navigation.push(`<a href="#${name}">${name} · ${count}</a>`)
    cards.push(`<div class="card"><div class="kicker">${escapeHtml(groupLabel)} · ${escapeHtml(name)} · ${escapeHtml(label)}</div>`
      + `<a href="#${name}"><div class="big">${count}</div>`
      + `<div class="target">目标：${target}</div></a></div>`)
    overview.push(row(
      `<a href="#${name}">${escapeHtml(name)}</a>`,
      String(count),
      target,
      count > 0 ? inline(group.overview) : '暂无',
    ))
    const rows = []
    entries.forEach((entry, index) => {
      const identifier = `${prefix}${index + 1}`
      rows.push(experience(entry, identifier))
      entryIds.add(identifier)
    })
    const content = rows.length > 0
      ? table(
        `${name} 类经验：一条经验一行。`,
        ['经验', '下一轮使用（环节 / 触发）', '改进动作与应用落点', '完成判据', '依据、状态与适用范围'],
        rows,
        'exp',
      )
      : '<p class="callout">暂无有证据支持的经验。</p>'
    sections.push(`<section id="${name}"><h2>${escapeHtml(name)} <span class="count">${count} 条</span></h2>`
      + `<p class="section-note">${escapeHtml(groupLabel)}。${escapeHtml(label)}。目标文件：${target}</p>${content}</section>`)
  }

  navigation.push('<a href="#updates">建议更新</a>', '<a href="#coverage">待验证与来源覆盖</a>')

  const updateRows = []
  for (const update of Array.isArray(report.updates) ? report.updates : []) {
    const identifier = String(update.experience ?? '')
    const action = String(update.action ?? '')
    if (!entryIds.has(identifier) || !['add', 'update', 'delete'].includes(action)) continue
    updateRows.push(`<tr><td class="u-ref"><a href="#${identifier}">${escapeHtml(identifier)}</a></td>`
      + `<td>${inline(update.target)}</td><td><span class="badge-${action}">${action}</span></td>`
      + `<td>${inline(update.text)}</td></tr>`)
  }
  const updates = updateRows.length > 0
    ? table(
      '更新动作：增加条款（add）、修订条款（update）、删除条款（delete）。',
      ['经验', '更新对象（文件 / 章节）', '动作', '更新内容'],
      updateRows,
      'updates-table',
    )
    : '<p class="callout">暂无建议更新。</p>'

  const covered = String(report.covered ?? '')
  const sources = (Array.isArray(report.sources) ? report.sources : []).map((source) => row(
    ...['platform', 'session', 'range', 'status', 'notes'].map((field) => inline(source[field])),
  ))
  const files = (Array.isArray(report.files) ? report.files : [])
    .map((file) => `<dt>${inline(file.label)}</dt><dd>${inline(file.detail)}</dd>`)
    .join('')

  return renderTemplate({
    subtitle: inline(report.subtitle),
    metadata: [...(Array.isArray(report.metadata) ? report.metadata : []), `生成时间 ${report.generated_at ?? ''}`]
      .map((value) => `<span>${inline(value)}</span>`)
      .join(''),
    lead: inline(report.lead),
    navigation: navigation.join('<span class="sep">/</span>'),
    locator_note: inline(report.locator_note),
    cards: cards.join(''),
    summary: items(report.summary, '暂无有证据支持的结论。'),
    overview: table('四类经验的目标文件与状态。', ['类别', '条数', '主要目标文件与章节', '状态概览'], overview),
    categories: sections.join(''),
    updates,
    covered: covered !== '' ? `<div class="callout"><strong>已覆盖：</strong>${inline(covered)}</div>` : '',
    pending: items(report.pending, '暂无待验证事项。'),
    sources: table(
      '按平台与会话逐项列出读取状态，包含未返回的 ID。',
      ['平台', '会话 / 项目', '读取范围', '状态', '限制与备注'],
      sources,
    ),
    files: files !== '' ? files : '<dt>项目文件</dt><dd>本次未对照项目文件。</dd>',
    limits: inline(report.limits),
    generated_at: inline(report.generated_at),
  })
}

export { escapeHtml, inline, STATUSES }
