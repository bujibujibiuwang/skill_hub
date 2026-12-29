/**
 * Client half of the Memory learning bundle.
 *
 * Registers one left-sidebar entry (`sidebar.panellist`) whose id addresses the
 * matching `main` panel. The panel lists recent DSH / Codex sessions, lets the
 * user select up to `maxSessions` of them, and asks the Host to extract lessons
 * and render the Session Learning Report. The panel renders no report content
 * itself; it serves the Host-written file in a sandboxed frame.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-memory-learning',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'memory-learning'
    const PANEL_ID = 'memory-learning'
    const ROUTE = '/memory-learning'
    const LIST_LIMIT = 20
    const DEFAULT_MAX_SELECTED = 6

    const ZH = {
      'panel': '记忆学习',
      'title': '记忆学习',
      'subtitle': '从本机会话提炼可复用的经验，生成 Session Learning Report。',
      'sourceLabel': '会话来源',
      'sourceDsh': 'DSH',
      'sourceCodex': 'Codex',
      'projectLabel': '学习项目',
      'projectNone': '暂无可用项目',
      'projectHint': '学习项目和 domain 范围由所选项目决定；报告写入该项目的 memories/（项目未注册时退回 ~/.dsh/memories/）。',
      'projectStat': '项目 {name}',
      'scopeLabel': '归档范围',
      'scopeAll': '全部',
      'scopeLive': '未归档',
      'scopeArchived': '已归档',
      'searchLabel': '搜索会话',
      'searchPlaceholder': '按标题、ID 或工作目录筛选',
      'refresh': '刷新',
      'loading': '正在读取会话列表…',
      'empty': '没有找到会话日志',
      'noMatches': '没有匹配的会话',
      'loadError': '无法读取会话列表',
      'retry': '重试',
      'generate': '生成学习报告',
      'generating': '正在提炼经验，请稍候…',
      'selected': '已选 {count}/{max}',
      'maxSelected': '一次最多选择 {max} 个会话。',
      'selectAll': '全选当前筛选',
      'clearSelection': '清空选择',
      'untitled': '未命名会话',
      'archived': '已归档',
      'meta': '{turns} · {size} · {time}',
      'resultTitle': '已生成学习报告',
      'open': '打开预览',
      'opening': '正在打开…',
      'closePreview': '收起预览',
      'regenerate': '重新生成',
      'copy': '复制路径',
      'copied': '已复制',
      'copyFailed': '复制失败，请手动选择路径。',
      'actionFailed': '操作失败',
      'download': '下载 HTML',
      'saveAs': '另存到…',
      'pickerFailed': '无法打开目录选择器',
      'openSystem': '用默认应用打开',
      'openedSystem': '已交给系统',
      'stats.sessions': '个会话',
      'stats.session': '个会话',
      'turns': '轮',
      'stats.messages': '条可见消息',
      'stats.message': '条可见消息',
      'stats.entries': '条经验',
      'stats.entry': '条经验',
      'stats.updates': '条建议更新',
      'stats.update': '条建议更新',
      'cat.none': '无',
      'cat.code': '编码',
      'cat.doc': '文档',
      'cat.test': '验证',
      'cat.domain': '领域',
      'hint': '报告保存在会话工作区的 memories/ 目录；工作区不可写时退回 ~/.dsh/memories。报告包含会话片段与绝对路径，建议把 memories/ 加入工作区的 .gitignore。报告本身为中文。提炼可能需要 1–3 分钟。',
      'privacy': '会话正文、项目 design.md/dev.md 与全局准则 SKILL.md 会作为证据发送给模型提供方；工具调用与系统注入内容按启发式过滤，可能仍有少量残留。',
      'privacyShort': '生成会把所选会话正文、项目 design.md/dev.md 与全局准则 SKILL.md 发送给模型提供方；报告只写入本地。',
      'progress': '正在提炼经验… 已用 {seconds} 秒（可能需要几分钟）',
      'sessionsHeading': '会话列表',
      'selectSession': '选择 {title}',
      'savedTo': '已另存到 {path}',
      'clearFilter': '清除筛选',
      'truncatedSessions': '有 {count} 个会话的消息被截断，详见报告覆盖限制。',
      'partialSessions': '有 {count} 个会话读取不完整，详见报告来源覆盖。',
      'count': '显示 {shown} / {total} 个会话',
      'broken': '日志无法读取',
      'errorDetail': '{label}：{message}',
      'generatedAnnounce': '已生成学习报告：{title}，保存于 {path}',
      'generatedAt': '生成于 {time}',
      'model': '模型 {model}',
      'err.unauthorized': '应用会话已失效，请刷新页面后重试。',
      'err.no_sessions': '请选择至少一个会话。',
      'err.too_many': '一次选择的会话过多。',
      'err.invalid_ids': '会话 ID 不合法。',
      'err.busy': '已有生成任务在进行，请稍候。',
      'err.no_route': '没有可用的模型路由：请在插件配置中设置 provider 与 model。',
      'err.timeout': '模型调用超时；请减少会话数或调大 timeoutMs。',
      'err.output_limit': '模型输出超过上限；请调大 maxOutputTokens，或选择更短的会话。',
      'err.llm_unavailable': 'LLM 服务不可用；请确认 profile 已加载 @deepseek-ai/dsh-llm。',
      'err.no_messages': '所选会话没有可见的用户/助手消息。',
      'err.preview_failed': '预览无法打开；报告可能已被移动或删除。',
      'err.invalid_project': '所选项目无效；请重新选择学习项目。',
      'err.project_mismatch': '所选会话不属于该项目；请只选择该项目下的会话。',
    }

    const EN = {
      'panel': 'Memory learning',
      'title': 'Memory learning',
      'subtitle': 'Distill reusable lessons from local sessions into a Session Learning Report.',
      'sourceLabel': 'Session source',
      'sourceDsh': 'DSH',
      'sourceCodex': 'Codex',
      'projectLabel': 'Learning project',
      'projectNone': 'No project available',
      'projectHint': 'The learning project sets the domain scope; the report is saved under that project\'s memories/ (or ~/.dsh/memories when it is not a registered workspace).',
      'projectStat': 'Project {name}',
      'scopeLabel': 'Archive scope',
      'scopeAll': 'All',
      'scopeLive': 'Unarchived',
      'scopeArchived': 'Archived',
      'searchLabel': 'Search sessions',
      'searchPlaceholder': 'Filter by title, id, or working directory',
      'refresh': 'Refresh',
      'loading': 'Loading sessions…',
      'empty': 'No session logs found',
      'noMatches': 'No matching sessions',
      'loadError': 'Could not load sessions',
      'retry': 'Retry',
      'generate': 'Generate report',
      'generating': 'Distilling lessons…',
      'selected': '{count}/{max} selected',
      'maxSelected': 'Select at most {max} sessions.',
      'selectAll': 'Select all shown',
      'clearSelection': 'Clear selection',
      'untitled': 'Untitled session',
      'archived': 'Archived',
      'meta': '{turns} · {size} · {time}',
      'resultTitle': 'Learning report generated',
      'open': 'Open preview',
      'opening': 'Opening…',
      'closePreview': 'Hide preview',
      'regenerate': 'Regenerate',
      'copy': 'Copy path',
      'copied': 'Copied',
      'copyFailed': 'Could not copy; select the path manually.',
      'actionFailed': 'Action failed',
      'download': 'Download HTML',
      'saveAs': 'Save as…',
      'pickerFailed': 'Could not open the directory picker',
      'openSystem': 'Open with default app',
      'openedSystem': 'Handed off',
      'stats.sessions': 'sessions',
      'stats.session': 'session',
      'turns': 'turns',
      'stats.messages': 'visible messages',
      'stats.message': 'visible message',
      'stats.entries': 'lessons',
      'stats.entry': 'lesson',
      'stats.updates': 'suggested updates',
      'stats.update': 'suggested update',
      'cat.none': 'none',
      'cat.code': 'code',
      'cat.doc': 'doc',
      'cat.test': 'test',
      'cat.domain': 'domain',
      'hint': 'Reports are saved in the session workspace\'s memories/ directory, or ~/.dsh/memories when that workspace is not writable. Reports contain session excerpts and absolute paths; consider adding memories/ to the workspace .gitignore. The generated report itself is Chinese, matching the skill. Extraction can take 1–3 minutes.',
      'privacy': 'Session text, project design.md/dev.md, and global guideline SKILL.md files are sent to the model provider as evidence; tool traffic and injected context are filtered heuristically and a small residue is possible.',
      'privacyShort': 'Generating sends selected session text, project design.md/dev.md, and global guideline SKILL.md files to the model provider; the report is written locally.',
      'progress': 'Distilling lessons… {seconds}s elapsed (up to a few minutes)',
      'sessionsHeading': 'Sessions',
      'selectSession': 'Select {title}',
      'savedTo': 'Saved to {path}',
      'clearFilter': 'Clear filter',
      'truncatedSessions': '{count} session(s) were truncated; see the report limits.',
      'partialSessions': '{count} session(s) were read partially; see the report sources.',
      'count': 'Showing {shown} of {total}',
      'broken': 'Unreadable log',
      'errorDetail': '{label}: {message}',
      'generatedAnnounce': 'Learning report generated: {title}, saved to {path}',
      'generatedAt': 'Generated {time}',
      'model': 'Model {model}',
      'err.unauthorized': 'The app session expired; refresh the page and retry.',
      'err.no_sessions': 'Select at least one session.',
      'err.too_many': 'Too many sessions selected.',
      'err.invalid_ids': 'A session id is invalid.',
      'err.busy': 'A generation is already running; wait for it to finish.',
      'err.no_route': 'No model route is available; set provider and model in the plugin config.',
      'err.timeout': 'The model call timed out; select fewer sessions or raise timeoutMs.',
      'err.output_limit': 'The model output hit its limit; raise maxOutputTokens or select shorter sessions.',
      'err.llm_unavailable': 'The LLM service is unavailable; confirm the profile loads @deepseek-ai/dsh-llm.',
      'err.no_messages': 'The selected sessions have no visible user/assistant messages.',
      'err.preview_failed': 'The preview could not be opened; the report may have moved or been deleted.',
      'err.invalid_project': 'The selected project is invalid; choose it again.',
      'err.project_mismatch': 'The selected sessions do not belong to that project; select only its sessions.',
    }

    const STYLE = [
      '.ml-page{display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;',
      'overflow:hidden;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);',
      'font-size:14px;line-height:1.6;}',
      '.ml-scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable;}',
      '.ml-content{display:flex;flex-direction:column;gap:14px;box-sizing:border-box;width:100%;',
      'max-width:960px;min-height:100%;margin:0 auto;',
      'padding:28px clamp(24px, 4vw, 48px) 48px;}',
      '[data-platform="darwin"] .ml-content{padding-top:calc(28px + var(--dsh-frame-top-clearance, 0px));}',
      '.ml-heading{display:flex;flex-direction:column;gap:2px;}',
      '.ml-title{margin:0;font-size:20px;line-height:28px;font-weight:500;letter-spacing:-0.01em;}',
      '.ml-subtitle{margin:0;font-size:13px;color:var(--dsw-alias-label-secondary);}',
      '.ml-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}',
      '.ml-seg{display:flex;flex:0 0 auto;overflow:hidden;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;}',
      '.ml-seg button{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);',
      'font:inherit;font-size:12px;line-height:1.6;padding:5px 10px;cursor:pointer;}',
      '.ml-seg button.is-on{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}',
      '.ml-seg button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px;}',
      '.ml-search{display:flex;flex:1;align-items:center;min-width:160px;padding:0 12px;',
      'border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);}',
      '.ml-search:focus-within{border-color:var(--dsw-alias-brand-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary);}',
      '.ml-search input{flex:1;min-width:0;height:34px;border:0;outline:0;background:transparent;',
      'color:inherit;font:inherit;font-size:13px;}',
      '.ml-search input::placeholder{color:var(--dsw-alias-state-idle-primary);}',
      '.ml-button{appearance:none;flex:0 0 auto;padding:5px 12px;border:0.5px solid var(--dsw-alias-border-l2);',
      'border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);',
      'font:inherit;font-size:12px;line-height:1.6;cursor:pointer;}',
      '.ml-button:hover:not(:disabled){border-color:var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);}',
      '.ml-button:disabled{opacity:.5;cursor:default;}',
      '.ml-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ml-button.is-primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);font-weight:600;}',
      '.ml-project{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}',
      '.ml-project-label{font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-project-select{height:34px;max-width:260px;padding:0 8px;border:0.5px solid var(--dsw-alias-border-l2);',
      'border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:13px;}',
      '.ml-project-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ml-project-path{flex:1;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;',
      'font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ml-project-empty{font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-selection{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 12px;',
      'border:0.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);}',
      '.ml-selection-count{flex:1;min-width:0;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-banner{padding:9px 12px;border:0.5px solid var(--dsw-alias-state-error-primary);border-radius:8px;',
      'color:var(--dsw-alias-state-error-primary);font-size:13px;}',
      '.ml-result{display:flex;flex-direction:column;gap:10px;padding:14px 16px;',
      'border:0.5px solid var(--dsw-alias-border-l3);border-radius:10px;background:var(--dsw-alias-bg-layer-1);}',
      '.ml-result-head{display:flex;align-items:center;gap:8px;min-width:0;}',
      '.ml-result-head h2{margin:0;font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ml-badge{flex:0 0 auto;padding:1px 8px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:999px;',
      'font-size:11px;color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-bg-layer-2);}',
      '.ml-stats{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-stats .is-strong{color:var(--dsw-alias-label-primary);font-weight:600;}',
      '.ml-path-row{display:flex;align-items:center;gap:8px;padding:8px 10px;',
      'border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);}',
      '.ml-path{flex:1;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;',
      'font-size:12px;word-break:break-all;}',
      '.ml-actions{display:flex;flex-wrap:wrap;gap:8px;}',
      '.ml-list-head{display:flex;align-items:baseline;gap:8px;font-size:12px;',
      'color:var(--dsw-alias-label-secondary);}',
      '.ml-rows{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none;}',
      '.ml-row{display:flex;align-items:center;gap:9px;width:100%;padding:8px 10px;text-align:left;',
      'border:0.5px solid var(--dsw-alias-border-l3);border-radius:10px;background:var(--dsw-alias-bg-layer-1);',
      'color:inherit;font:inherit;cursor:pointer;}',
      '.ml-row:hover{border-color:var(--dsw-alias-border-l2);}',
      '.ml-row:focus-within{border-color:var(--dsw-alias-brand-primary);}',
      '.ml-row.is-selected{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2);}',
      '.ml-row.is-bad{cursor:default;}',
      '.ml-check{flex:0 0 auto;width:18px;height:18px;margin:0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer;}',
      '.ml-check:disabled{opacity:.5;cursor:default;}',
      '.ml-check:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.ml-row-main{display:flex;flex:1;flex-direction:column;gap:1px;min-width:0;}',
      '.ml-row-title{display:flex;align-items:center;gap:6px;min-width:0;font-size:14px;font-weight:500;}',
      '.ml-row-title-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ml-row-meta{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap;}',
      '.ml-row-cwd{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap;}',
      '.ml-row-meta.is-bad{color:var(--dsw-alias-state-error-primary);}',
      '.ml-archived{flex:0 0 auto;padding:0 6px;border:0.5px solid var(--dsw-alias-border-l2);',
      'border-radius:999px;font-size:11px;font-weight:400;color:var(--dsw-alias-label-secondary);}',
      '.ml-empty{display:flex;flex-direction:column;gap:6px;padding:28px 0;',
      'color:var(--dsw-alias-label-secondary);font-size:13px;}',
      '.ml-hint{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}',
      '.ml-preview{display:flex;flex-direction:column;overflow:hidden;border:0.5px solid var(--dsw-alias-border-l3);',
      'border-radius:10px;background:var(--dsw-alias-bg-layer-1);}',
      '.ml-preview-head{display:flex;align-items:center;gap:8px;padding:8px 10px;',
      'border-bottom:0.5px solid var(--dsw-alias-border-l3);}',
      '.ml-preview-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      'font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-frame{display:block;width:100%;height:70vh;min-height:420px;border:0;background:var(--dsw-alias-bg-base);}',
      '.ml-note{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-notice{margin:0;font-size:12px;color:var(--dsw-alias-state-success-primary);}',
      '.ml-disclosure{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ml-progress{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '@media (max-width: 767px){.ml-content{padding-inline:20px;}}',
    ].join('')

    /** Report route URL for one endpoint and its query. */
    function routeUrl(path, params) {
      const url = new URL(ROUTE + path, window.location.origin)
      for (const [key, value] of Object.entries(params ?? {})) {
        if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
      }
      return url
    }

    /** Fetch one JSON endpoint; a non-ok answer carries a readable message. */
    async function callJson(path, params, method = 'GET') {
      const response = await fetch(routeUrl(path, params), {
        method,
        headers: { accept: 'application/json' },
      })
      let body = null
      try {
        body = await response.json()
      } catch (_error) {
        body = null
      }
      if (response.ok && body && body.ok === true) return body
      const message = body && typeof body.error === 'string' ? body.error : `HTTP ${response.status}`
      const error = new Error(message)
      error.status = response.status
      if (body && typeof body.code === 'string') error.code = body.code
      else if (response.status === 401 || response.status === 403) error.code = 'unauthorized'
      else if (response.status === 429) error.code = 'busy'
      throw error
    }

    /** Localize a host error code, falling back to the host's message. */
    function errorText(t, error) {
      const code = error !== null && typeof error === 'object' ? error.code : ''
      if (typeof code === 'string' && code !== '') {
        const key = `err.${code}`
        const localized = t(key)
        if (localized !== key) return localized
      }
      return error instanceof Error ? error.message : String(error)
    }

    function formatSize(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return ''
      if (bytes === 0) return '0 KB'
      if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      return `${Math.max(1, Math.round(bytes / 1024))} KB`
    }

    /** "N lessons" with the singular form for one. */
    function countText(t, count, singularKey, pluralKey) {
      return `${count} ${t(count === 1 ? singularKey : pluralKey)}`
    }

    /** Format the response timestamp in the browser locale, not the report's Chinese locale. */
    function reportTime(report) {
      if (report !== null && typeof report === 'object' && typeof report.generatedAtIso === 'string') {
        const date = new Date(report.generatedAtIso)
        if (Number.isFinite(date.getTime())) {
          try {
            return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
          } catch (_error) {
            // Fall through to the report's own string.
          }
        }
      }
      return report !== null && typeof report === 'object' && typeof report.generatedAt === 'string'
        ? report.generatedAt : ''
    }

    function formatTime(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
      try {
        return new Intl.DateTimeFormat(undefined, {
          month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
        }).format(new Date(ms))
      } catch (_error) {
        return new Date(ms).toISOString().slice(5, 16).replace('T', ' ')
      }
    }

    /** Sidebar entry glyph: a memory chip with a spark. */
    function MemoryIcon({ size = 18 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        style: { display: 'block', flex: '0 0 auto' },
      },
        h('rect', { x: '5', y: '7', width: '14', height: '12', rx: '2.4' }),
        h('path', { d: 'M9 7V4.5M12 7V4.5M15 7V4.5M9 19v2.5M12 19v2.5M15 19v2.5' }),
        h('path', { d: 'M9.2 12.4h2.2M12.6 12.4h2.2M9.2 15h5.6' }),
      )
    }

    /**
     * Render the memory-learning panel: source switch, session list,
     * multi-selection, generation, and the report preview/actions.
     */
    function MemoryPage(props) {
      const t = typeof props.t === 'function' ? props.t : key => key
      const pickDirectory = props.pickDirectory
      const [sessions, setSessions] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [listError, setListError] = React.useState(null)
      const [query, setQuery] = React.useState('')
      const [source, setSource] = React.useState('dsh')
      const [archiveScope, setArchiveScope] = React.useState('all')
      const [projectRoot, setProjectRoot] = React.useState('')
      const [selected, setSelected] = React.useState(() => new Set())
      const [maxSelected, setMaxSelected] = React.useState(DEFAULT_MAX_SELECTED)
      const [busy, setBusy] = React.useState(false)
      const [result, setResult] = React.useState(null)
      const [actionError, setActionError] = React.useState(null)
      const [copied, setCopied] = React.useState(false)
      const [previewOpen, setPreviewOpen] = React.useState(false)
      const [opened, setOpened] = React.useState(false)
      const [picking, setPicking] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      const [elapsed, setElapsed] = React.useState(0)
      const [previewBusy, setPreviewBusy] = React.useState(false)
      const alive = React.useRef(true)
      const copyTimer = React.useRef(null)
      const openedTimer = React.useRef(null)
      const resultCard = React.useRef(null)
      const banner = React.useRef(null)
      const loadSeq = React.useRef(0)
      const busyRef = React.useRef(false)
      const pickingRef = React.useRef(false)
      const timerRef = React.useRef(null)

      const load = async (nextSource = source, nextScope = archiveScope) => {
        const seq = loadSeq.current + 1
        loadSeq.current = seq
        setLoading(true)
        setListError(null)
        try {
          const body = await callJson('/list', { limit: LIST_LIMIT, source: nextSource, archived: nextScope })
          if (alive.current && seq === loadSeq.current) {
            const nextSessions = Array.isArray(body.sessions) ? body.sessions : []
            const availableProjects = []
            const seenProjects = new Set()
            for (const session of nextSessions) {
              if (typeof session.projectRoot !== 'string' || session.projectRoot === '' || seenProjects.has(session.projectRoot)) continue
              seenProjects.add(session.projectRoot)
              availableProjects.push(session.projectRoot)
            }
            const nextProjectRoot = availableProjects.includes(projectRoot)
              ? projectRoot
              : (availableProjects[0] ?? '')
            setSessions(nextSessions)
            setProjectRoot(nextProjectRoot)
            setSelected((previous) => {
              const available = new Set(nextSessions
                .filter((session) => nextProjectRoot === '' || session.projectRoot === nextProjectRoot)
                .map((session) => session.id))
              const cap = Number.isInteger(body.maxSessions) && body.maxSessions > 0 ? body.maxSessions : maxSelected
              return new Set([...previous].filter((id) => available.has(id)).slice(0, cap))
            })
            if (Number.isInteger(body.maxSessions) && body.maxSessions > 0) setMaxSelected(body.maxSessions)
          }
        } catch (error) {
          if (alive.current && seq === loadSeq.current) {
            setSessions(null)
            setListError(errorText(t, error))
          }
        } finally {
          if (alive.current && seq === loadSeq.current) setLoading(false)
        }
      }

      const switchSource = (next) => {
        if (next === source || busyRef.current) return
        setSource(next)
        setSessions(null)
        setSelected(new Set())
        setResult(null)
        setPreviewOpen(false)
        setActionError(null)
        setCopied(false)
        setOpened(false)
        setNotice('')
        setElapsed(0)
        void load(next)
      }

      const switchScope = (next) => {
        if (next === archiveScope || busyRef.current) return
        setArchiveScope(next)
        setSessions(null)
        setSelected(new Set())
        setResult(null)
        setPreviewOpen(false)
        setActionError(null)
        setNotice('')
        setElapsed(0)
        void load(source, next)
      }

      const switchProject = (next) => {
        if (next === projectRoot || busyRef.current) return
        setProjectRoot(next)
        setSelected(new Set())
        setResult(null)
        setPreviewOpen(false)
        setActionError(null)
        setNotice('')
      }

      React.useEffect(() => {
        alive.current = true
        void load()
        return () => {
          alive.current = false
          if (copyTimer.current !== null) clearTimeout(copyTimer.current)
          if (openedTimer.current !== null) clearTimeout(openedTimer.current)
          if (timerRef.current !== null) clearInterval(timerRef.current)
        }
      }, [])

      React.useEffect(() => {
        if (result !== null && resultCard.current !== null) resultCard.current.scrollIntoView({ block: 'nearest' })
      }, [result])

      React.useEffect(() => {
        if (actionError !== null && banner.current !== null) banner.current.scrollIntoView({ block: 'nearest' })
      }, [actionError])

      const toggle = (session) => {
        if (busyRef.current) return
        if (session.error) return
        if (!selected.has(session.id) && selected.size >= maxSelected) {
          setActionError(t('maxSelected', { max: maxSelected }))
          return
        }
        setActionError(null)
        setNotice('')
        setSelected((previous) => {
          const next = new Set(previous)
          if (next.has(session.id)) next.delete(session.id)
          else next.add(session.id)
          return next
        })
      }

      const selectAllFiltered = (rows) => {
        if (busyRef.current) return
        setSelected((previous) => {
          const next = new Set(previous)
          for (const session of rows) {
            if (session.error) continue
            if (next.size >= maxSelected) break
            next.add(session.id)
          }
          return next
        })
        setActionError(null)
        setNotice('')
      }

      const clearSelection = () => {
        if (busyRef.current) return
        setSelected(new Set())
        setActionError(null)
        setNotice('')
      }

      const generateWith = async (ids, requestSource, targetProject) => {
        if (busyRef.current || ids.length === 0 || targetProject === '') return
        busyRef.current = true
        setBusy(true)
        setActionError(null)
        setNotice('')
        setCopied(false)
        setOpened(false)
        setElapsed(0)
        const startedAt = Date.now()
        if (timerRef.current !== null) clearInterval(timerRef.current)
        timerRef.current = setInterval(() => {
          if (alive.current) setElapsed(Math.floor((Date.now() - startedAt) / 1000))
        }, 1000)
        try {
          const body = await callJson('/generate', { source: requestSource, ids: ids.join(','), project: targetProject }, 'POST')
          if (!alive.current) return
          setResult(body)
        } catch (error) {
          if (alive.current) setActionError(errorText(t, error))
        } finally {
          busyRef.current = false
          if (timerRef.current !== null) {
            clearInterval(timerRef.current)
            timerRef.current = null
          }
          if (alive.current) setBusy(false)
        }
      }

      const generate = () => { void generateWith([...selected], source, projectRoot) }

      const copyPath = async (path) => {
        setActionError(null)
        try {
          await navigator.clipboard.writeText(path)
          setCopied(true)
          if (copyTimer.current !== null) clearTimeout(copyTimer.current)
          copyTimer.current = setTimeout(() => {
            if (alive.current) setCopied(false)
          }, 1600)
        } catch (_error) {
          setActionError(t('copyFailed'))
        }
      }

      const downloadReport = async () => {
        if (result === null) return
        setActionError(null)
        try {
          const response = await fetch(routeUrl('/preview', { path: result.path }))
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const blob = await response.blob()
          const url = URL.createObjectURL(blob)
          const anchor = document.createElement('a')
          anchor.href = url
          anchor.download = result.path.split(/[\\/]/).pop() || 'Session Learning Report.html'
          anchor.click()
          setTimeout(() => { URL.revokeObjectURL(url) }, 30000)
        } catch (error) {
          if (alive.current) setActionError(errorText(t, error))
        }
      }

      const saveAs = async () => {
        if (result === null || busyRef.current || pickingRef.current || typeof pickDirectory !== 'function') return
        pickingRef.current = true
        setActionError(null)
        setNotice('')
        setPicking(true)
        try {
          const picked = await pickDirectory()
          if (picked === null || picked === undefined) return
          if (picked.ok === false) {
            const code = picked.error && typeof picked.error === 'object' ? picked.error.code : ''
            if (code === 'cancelled' || code === 'canceled') return
            throw new Error(picked.error && picked.error.message ? picked.error.message : t('pickerFailed'))
          }
          const directory = typeof picked.value === 'string' ? picked.value
            : typeof picked.path === 'string' ? picked.path : ''
          if (directory === '') return
          const body = await callJson('/save-as', { path: result.path, dir: directory }, 'POST')
          if (!alive.current) return
          setResult(previous => (previous === null ? previous : { ...previous, path: body.path }))
          setCopied(false)
          setPreviewOpen(false)
          setNotice(t('savedTo', { path: body.path }))
        } catch (error) {
          if (alive.current) setActionError(errorText(t, error))
        } finally {
          pickingRef.current = false
          if (alive.current) setPicking(false)
        }
      }

      const openInSystem = async () => {
        if (result === null) return
        setActionError(null)
        try {
          await callJson('/open', { path: result.path }, 'POST')
          setOpened(true)
          if (openedTimer.current !== null) clearTimeout(openedTimer.current)
          openedTimer.current = setTimeout(() => {
            if (alive.current) setOpened(false)
          }, 2500)
        } catch (error) {
          if (alive.current) setActionError(errorText(t, error))
        }
      }

      const togglePreview = async () => {
        if (result === null || previewBusy) return
        if (previewOpen) {
          setPreviewOpen(false)
          return
        }
        setActionError(null)
        setPreviewBusy(true)
        try {
          const response = await fetch(routeUrl('/preview', { path: result.path }), { method: 'HEAD' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          if (alive.current) setPreviewOpen(true)
        } catch (_error) {
          if (alive.current) setActionError(t('err.preview_failed'))
        } finally {
          if (alive.current) setPreviewBusy(false)
        }
      }

      const needle = query.trim().toLowerCase()
      const projectMap = new Map()
      for (const session of sessions ?? []) {
        if (typeof session.projectRoot !== 'string' || session.projectRoot === '') continue
        const entry = projectMap.get(session.projectRoot) ?? {
          root: session.projectRoot,
          name: session.projectName || session.projectRoot.split(/[\\/]/).filter(Boolean).pop() || session.projectRoot,
          count: 0,
        }
        entry.count += 1
        projectMap.set(session.projectRoot, entry)
      }
      const projects = [...projectMap.values()].sort((left, right) => left.name.localeCompare(right.name) || left.root.localeCompare(right.root))
      const projectSessions = (sessions ?? []).filter((session) => projectRoot === '' || session.projectRoot === projectRoot)
      const rows = projectSessions.filter((session) => {
        if (needle === '') return true
        return `${session.title ?? ''} ${session.id ?? ''} ${session.cwd ?? ''}`.toLowerCase().includes(needle)
      })

      const report = result !== null && result.report !== null && typeof result.report === 'object' ? result.report : null
      const entries = report !== null && report.entries !== null && typeof report.entries === 'object' ? report.entries : {}
      const totalEntries = report !== null && Number.isInteger(report.totalEntries)
        ? report.totalEntries
        : ['code', 'doc', 'test', 'domain'].reduce((sum, name) => sum + (Number(entries[name]) || 0), 0)
      const categoryText = ['code', 'doc', 'test', 'domain']
        .filter((name) => Number(entries[name]) > 0)
        .map((name) => `${t(`cat.${name}`)} ${Number(entries[name])}`)
        .join(' · ') || t('cat.none')

      const listBody = (() => {
        if (listError !== null) {
          return h('div', { className: 'ml-empty', role: 'alert' },
            h('span', null, t('errorDetail', { label: t('loadError'), message: listError })),
            h('button', { type: 'button', className: 'ml-button', onClick: () => { void load() } }, t('retry')),
          )
        }
        if (loading && sessions === null) {
          return h('div', { className: 'ml-empty', role: 'status' }, t('loading'))
        }
        if (rows.length === 0) {
          const noSessions = sessions !== null && sessions.length === 0
          return h('div', { className: 'ml-empty', role: 'status' },
            h('span', null, noSessions || needle === '' ? t('empty') : t('noMatches')),
            needle !== '' && !noSessions
              ? h('button', { type: 'button', className: 'ml-button', onClick: () => { setQuery('') } }, t('clearFilter'))
              : null)
        }
        return h('ul', { className: 'ml-rows', 'aria-busy': busy, 'aria-labelledby': 'ml-sessions-heading' },
          rows.map((session) => {
            const title = session.title || t('untitled')
            const meta = session.error
              ? `${t('broken')} · ${session.error}`
              : t('meta', {
                turns: `${session.turns ?? 0} ${t('turns')}`,
                size: formatSize(session.size),
                time: formatTime(session.updated),
              })
            const isSelected = selected.has(session.id)
            const className = ['ml-row', isSelected ? 'is-selected' : '', session.error ? 'is-bad' : ''].filter(Boolean).join(' ')
            return h('li', { key: session.id },
              h('label', { className },
                h('input', {
                  type: 'checkbox',
                  className: 'ml-check',
                  checked: isSelected,
                  disabled: busy || session.error !== undefined,
                  onChange: () => { toggle(session) },
                  'aria-label': t('selectSession', { title }),
                }),
                h('span', { className: 'ml-row-main' },
                  h('span', { className: 'ml-row-title' },
                    h('span', { className: 'ml-row-title-text' }, title),
                    session.archived ? h('span', { className: 'ml-archived' }, t('archived')) : null),
                  h('span', { className: ['ml-row-meta', session.error ? 'is-bad' : ''].filter(Boolean).join(' ') }, meta),
                  session.cwd ? h('span', { className: 'ml-row-cwd' }, session.cwd) : null,
                ),
              ))
          }))
      })()

      return h('section', { className: 'ml-page', 'aria-label': t('title') },
        h('style', null, STYLE),
        h('div', { className: 'ml-scroll' },
          h('div', { className: 'ml-content' },
            h('header', { className: 'ml-heading' },
              h('h1', { className: 'ml-title' }, t('title')),
              h('p', { className: 'ml-subtitle' }, t('subtitle')),
            ),
            h('div', { className: 'ml-toolbar' },
              h('div', { className: 'ml-seg', role: 'group', 'aria-label': t('sourceLabel') },
                h('button', { type: 'button', className: source === 'dsh' ? 'is-on' : '', 'aria-pressed': source === 'dsh', disabled: busy, onClick: () => { switchSource('dsh') } }, t('sourceDsh')),
                h('button', { type: 'button', className: source === 'codex' ? 'is-on' : '', 'aria-pressed': source === 'codex', disabled: busy, onClick: () => { switchSource('codex') } }, t('sourceCodex')),
              ),
              source === 'codex' && h('div', { className: 'ml-seg', role: 'group', 'aria-label': t('scopeLabel') },
                h('button', { type: 'button', className: archiveScope === 'all' ? 'is-on' : '', 'aria-pressed': archiveScope === 'all', disabled: busy, onClick: () => { switchScope('all') } }, t('scopeAll')),
                h('button', { type: 'button', className: archiveScope === 'live' ? 'is-on' : '', 'aria-pressed': archiveScope === 'live', disabled: busy, onClick: () => { switchScope('live') } }, t('scopeLive')),
                h('button', { type: 'button', className: archiveScope === 'archived' ? 'is-on' : '', 'aria-pressed': archiveScope === 'archived', disabled: busy, onClick: () => { switchScope('archived') } }, t('scopeArchived')),
              ),
              h('div', { className: 'ml-search' },
                h('input', {
                  type: 'search',
                  placeholder: t('searchPlaceholder'),
                  'aria-label': t('searchLabel'),
                  value: query,
                  onChange: event => { setQuery(event.target.value) },
                }),
              ),
              h('button', { type: 'button', className: 'ml-button', onClick: () => { void load() }, disabled: loading || busy }, t('refresh')),
            ),
            h('div', { className: 'ml-project' },
              h('label', { className: 'ml-project-label', ...(projects.length > 0 ? { htmlFor: 'ml-project-select' } : {}) }, t('projectLabel')),
              projects.length > 0
                ? h('select', {
                  id: 'ml-project-select',
                  className: 'ml-project-select',
                  value: projectRoot,
                  disabled: busy,
                  onChange: event => { switchProject(event.target.value) },
                }, projects.map((project) => h('option', { key: project.root, value: project.root },
                  `${project.name} (${project.count})`)))
                : h('span', { className: 'ml-project-empty' }, t('projectNone')),
              projectRoot !== '' ? h('code', { className: 'ml-project-path', title: projectRoot }, projectRoot) : null,
            ),
            h('p', { className: 'ml-disclosure' }, t('projectHint')),
            h('div', { className: 'ml-selection' },
              h('span', { className: 'ml-selection-count' }, t('selected', { count: selected.size, max: maxSelected })),
              h('button', {
                type: 'button',
                className: 'ml-button',
                disabled: busy || rows.length === 0,
                onClick: () => { selectAllFiltered(rows) },
              }, t('selectAll')),
              h('button', {
                type: 'button',
                className: 'ml-button',
                disabled: busy || selected.size === 0,
                onClick: clearSelection,
              }, t('clearSelection')),
              h('button', {
                type: 'button',
                className: 'ml-button is-primary',
                disabled: busy || selected.size === 0 || projectRoot === '',
                onClick: generate,
              }, busy ? t('generating') : t('generate')),
            ),
            h('p', { className: 'ml-disclosure' }, t('privacyShort')),
            busy && h('p', { className: 'ml-progress', role: 'status', 'aria-live': 'polite' },
              t('progress', { seconds: elapsed })),
            actionError !== null && h('div', { className: 'ml-banner', role: 'alert', ref: banner },
              t('errorDetail', { label: t('actionFailed'), message: actionError })),
            result !== null && report !== null && h('div', { className: 'ml-result', ref: resultCard },
              h('span', { className: 'ml-sr', role: 'status', 'aria-live': 'polite' },
                t('generatedAnnounce', { title: report.title || t('untitled'), path: result.path })),
              h('div', { className: 'ml-result-head' },
                h('h2', null, report.title || t('untitled')),
                h('span', { className: 'ml-badge' }, t('resultTitle')),
              ),
              h('div', { className: 'ml-stats' },
                h('span', { className: 'is-strong' }, countText(t, totalEntries, 'stats.entry', 'stats.entries')),
                h('span', null, categoryText),
                h('span', null, `${countText(t, report.sessions, 'stats.session', 'stats.sessions')} · ${countText(t, report.messages, 'stats.message', 'stats.messages')}`),
                h('span', null, countText(t, report.updates, 'stats.update', 'stats.updates')),
                h('span', null, report.source === 'codex' ? 'Codex' : 'DSH'),
                report.projectName ? h('span', null, t('projectStat', { name: report.projectName })) : null,
                report.model ? h('span', null, t('model', { model: report.model })) : null,
              ),
              reportTime(report) !== '' ? h('p', { className: 'ml-note' }, t('generatedAt', { time: reportTime(report) })) : null,
              report.truncatedSessions > 0
                ? h('p', { className: 'ml-note' }, t('truncatedSessions', { count: report.truncatedSessions }))
                : null,
              report.partialSessions > 0
                ? h('p', { className: 'ml-note' }, t('partialSessions', { count: report.partialSessions }))
                : null,
              notice !== '' ? h('p', { className: 'ml-notice', role: 'status' }, notice) : null,
              h('div', { className: 'ml-path-row' },
                h('code', { className: 'ml-path', title: result.path }, result.path),
                h('button', { type: 'button', className: 'ml-button', onClick: () => { void copyPath(result.path) } },
                  copied ? t('copied') : t('copy')),
                h('span', { className: 'ml-sr', role: 'status', 'aria-live': 'polite' }, copied ? t('copied') : ''),
              ),
              h('div', { className: 'ml-actions' },
                h('button', {
                  type: 'button',
                  className: 'ml-button is-primary',
                  'aria-expanded': previewOpen,
                  disabled: previewBusy,
                  onClick: () => { void togglePreview() },
                }, previewBusy ? t('opening') : previewOpen ? t('closePreview') : t('open')),
                h('button', { type: 'button', className: 'ml-button', onClick: () => { void openInSystem() } },
                  opened ? t('openedSystem') : t('openSystem')),
                h('button', { type: 'button', className: 'ml-button', onClick: () => { void downloadReport() } }, t('download')),
                typeof pickDirectory === 'function' && h('button', { type: 'button', className: 'ml-button', disabled: picking, onClick: () => { void saveAs() } }, t('saveAs')),
                h('button', {
                  type: 'button',
                  className: 'ml-button',
                  disabled: busy,
                  onClick: () => {
                    if (result === null || report === null) return
                    const ids = Array.isArray(report.sessionIds) ? report.sessionIds : []
                    void generateWith(ids, report.source === 'codex' ? 'codex' : 'dsh', report.projectRoot || projectRoot)
                  },
                }, busy ? t('generating') : t('regenerate')),
              ),
            ),
            result !== null && previewOpen && h('div', { className: 'ml-preview' },
              h('div', { className: 'ml-preview-head' },
                h('span', { className: 'ml-preview-title' }, report !== null ? (report.title || t('untitled')) : t('untitled')),
                h('button', { type: 'button', className: 'ml-button', onClick: () => { setPreviewOpen(false) } }, t('closePreview')),
              ),
              h('iframe', {
                key: `${result.path}:${report !== null ? report.generatedAt : ''}`,
                className: 'ml-frame',
                title: report !== null ? (report.title || t('untitled')) : t('untitled'),
                sandbox: '',
                src: routeUrl('/preview', { path: result.path }).toString(),
              }),
            ),
            h('h2', { className: 'ml-sr', id: 'ml-sessions-heading' }, t('sessionsHeading')),
            h('div', { className: 'ml-list-head' },
              sessions !== null && h('span', null, t('count', { shown: rows.length, total: projectSessions.length })),
            ),
            listBody,
            h('p', { className: 'ml-hint' }, t('privacy')),
            h('p', { className: 'ml-hint' }, t('hint')),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale', 'remote'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'memory-learning: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({
            pickDirectory: () => ctx.remote.directoryPicker.pick(),
          }),
        }, MemoryPage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 21,
          locale: NS,
          label: () => t('panel'),
        }, MemoryIcon))
      },
    }
  },
})
