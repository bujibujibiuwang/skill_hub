/**
 * Client half of the Session trace bundle.
 *
 * Registers one left-sidebar entry (`sidebar.panellist`) whose id addresses the
 * matching `main` panel. The panel lists recent v4 sessions from this Host's
 * log store and asks the Host route to render or save the standalone HTML
 * report; it renders no part of the report itself.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-session-trace',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'session-trace'
    const PANEL_ID = 'session-trace'
    const ROUTE = '/session-trace'
    const LIST_LIMIT = 40

    const ZH = {
      'panel': '会话轨迹',
      'title': '会话轨迹',
      'subtitle': '把本机会话日志渲染成单文件 HTML 轨迹，便于复盘与分享。',
      'sourceLabel': '会话来源',
      'sourceDsh': 'DSH',
      'sourceCodex': 'Codex',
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
      'generate': '生成轨迹',
      'generating': '生成中…',
      'untitled': '未命名会话',
      'archived': '已归档',
      'markSession': '标记为有效会话',
      'unmarkSession': '取消标记',
      'onlyMarked': '只看已标记',
      'meta': '{turns} · {size} · {time}',
      'resultTitle': '已生成轨迹',
      'open': '打开预览',
      'regenerate': '重新生成',
      'copy': '复制路径',
      'copied': '已复制',
      'copyFailed': '复制失败，请手动选择路径。',
      'actionFailed': '操作失败',
      'download': '下载 HTML',
      'saveAs': '另存到…',
      'pickerFailed': '无法打开目录选择器',
      'openSystem': '用系统浏览器打开',
      'openedSystem': '已打开',
      'closePreview': '收起预览',
      'stats.turns': '轮',
      'stats.turn': '轮',
      'stats.steps': '步',
      'stats.step': '步',
      'stats.tools': '次工具调用',
      'stats.tool': '次工具调用',
      'stats.errors': '错误',
      'stats.error': '错误',
      'stats.warnings': '非零退出',
      'stats.warning': '非零退出',
      'hint': '轨迹由本机会话日志生成，保存在会话工作区的 trajectories/ 目录；工作区不可写时退回 ~/.dsh/trajectories。内容不会上传。列表只显示最近 40 个会话。',
      'count': '共 {total} 个会话，显示 {shown} 个',
      'broken': '日志无法读取',
      'truncated': '会话仍在写入，报告可能缺少末尾内容。',
      'errorDetail': '{label}：{message}',
      'generatedAnnounce': '已生成轨迹：{title}，保存于 {path}',
    }

    const EN = {
      'panel': 'Session trace',
      'title': 'Session trace',
      'subtitle': 'Render a local session log into a standalone HTML trajectory to review and share.',
      'sourceLabel': 'Session source',
      'sourceDsh': 'DSH',
      'sourceCodex': 'Codex',
      'scopeLabel': 'Archive scope',
      'scopeAll': 'All',
      'scopeLive': 'Active',
      'scopeArchived': 'Archived',
      'searchLabel': 'Search sessions',
      'searchPlaceholder': 'Filter by title, id, or working directory',
      'refresh': 'Refresh',
      'loading': 'Loading sessions…',
      'empty': 'No session logs found',
      'noMatches': 'No matching sessions',
      'loadError': 'Could not load sessions',
      'retry': 'Retry',
      'generate': 'Generate',
      'generating': 'Generating…',
      'untitled': 'Untitled session',
      'archived': 'Archived',
      'markSession': 'Mark as effective session',
      'unmarkSession': 'Remove mark',
      'onlyMarked': 'Marked only',
      'meta': '{turns} · {size} · {time}',
      'resultTitle': 'Trajectory generated',
      'open': 'Open preview',
      'regenerate': 'Regenerate',
      'copy': 'Copy path',
      'copied': 'Copied',
      'copyFailed': 'Could not copy; select the path manually.',
      'actionFailed': 'Action failed',
      'download': 'Download HTML',
      'saveAs': 'Save as…',
      'pickerFailed': 'Could not open the directory picker',
      'openSystem': 'Open in system browser',
      'openedSystem': 'Opened',
      'closePreview': 'Collapse preview',
      'stats.turns': 'turns',
      'stats.turn': 'turn',
      'stats.steps': 'steps',
      'stats.step': 'step',
      'stats.tools': 'tool calls',
      'stats.tool': 'tool call',
      'stats.errors': 'errors',
      'stats.error': 'error',
      'stats.warnings': 'non-zero exits',
      'stats.warning': 'non-zero exit',
      'hint': 'Trajectories are built from local session logs and saved under the session workspace\'s trajectories/ directory, or ~/.dsh/trajectories when that workspace is not writable. Nothing is uploaded. The list shows the 40 most recent sessions.',
      'count': '{shown} of {total} sessions',
      'broken': 'Unreadable log',
      'truncated': 'The session is still being written; the report may miss its tail.',
      'errorDetail': '{label}: {message}',
      'generatedAnnounce': 'Trajectory generated: {title}, saved to {path}',
    }

    const STYLE = [
      '.st-page{display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;',
      'overflow:hidden;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);',
      'font-size:14px;line-height:1.6;}',
      '.st-scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable;}',
      '.st-content{display:flex;flex-direction:column;gap:14px;box-sizing:border-box;width:100%;',
      'max-width:960px;min-height:100%;margin:0 auto;',
      'padding:28px clamp(24px, 4vw, 48px) 48px;}',
      '[data-platform="darwin"] .st-content{padding-top:calc(28px + var(--dsh-frame-top-clearance, 0px));}',
      '.st-heading{display:flex;flex-direction:column;gap:2px;}',
      '.st-title{margin:0;font-size:20px;line-height:28px;font-weight:500;letter-spacing:-0.01em;}',
      '.st-subtitle{margin:0;font-size:13px;color:var(--dsw-alias-label-secondary);}',
      '.st-toolbar{display:flex;align-items:center;gap:8px;}',
      '.st-seg{display:flex;flex:0 0 auto;overflow:hidden;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;}',
      '.st-seg button{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);',
      'font:inherit;font-size:12px;line-height:1.6;padding:5px 10px;cursor:pointer;}',
      '.st-seg button.is-on{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}',
      '.st-seg button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px;}',
      '.st-search{display:flex;flex:1;align-items:center;min-width:0;padding:0 12px;',
      'border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);}',
      '.st-search:focus-within{border-color:var(--dsw-alias-brand-primary);}',
      '.st-search input{flex:1;min-width:0;height:34px;border:0;outline:0;background:transparent;',
      'color:inherit;font:inherit;font-size:13px;}',
      '.st-search input::placeholder{color:var(--dsw-alias-state-idle-primary);}',
      '.st-button{appearance:none;flex:0 0 auto;padding:5px 12px;border:0.5px solid var(--dsw-alias-border-l2);',
      'border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);',
      'font:inherit;font-size:12px;line-height:1.6;cursor:pointer;}',
      '.st-button:hover:not(:disabled){border-color:var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);}',
      '.st-button:disabled{opacity:.5;cursor:default;}',
      '.st-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.st-button.is-emphasis{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);}',
      '.st-banner{padding:9px 12px;border:0.5px solid var(--dsw-alias-state-error-primary);border-radius:8px;',
      'color:var(--dsw-alias-state-error-primary);font-size:13px;}',
      '.st-result{display:flex;flex-direction:column;gap:10px;padding:14px 16px;',
      'border:0.5px solid var(--dsw-alias-border-l3);border-radius:10px;background:var(--dsw-alias-bg-layer-1);}',
      '.st-result-head{display:flex;align-items:center;gap:8px;min-width:0;}',
      '.st-result-head h2{margin:0;font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.st-badge{flex:0 0 auto;padding:1px 8px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:999px;',
      'font-size:11px;color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-bg-layer-2);}',
      '.st-stats{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.st-stats .is-bad{color:var(--dsw-alias-state-error-primary);}',
      '.st-path-row{display:flex;align-items:center;gap:8px;padding:8px 10px;',
      'border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);}',
      '.st-path{flex:1;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;',
      'font-size:12px;word-break:break-all;}',
      '.st-actions{display:flex;flex-wrap:wrap;gap:8px;}',
      '.st-list-head{display:flex;align-items:baseline;gap:8px;font-size:12px;',
      'color:var(--dsw-alias-label-secondary);}',
      '.st-rows{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none;}',
      '.st-row{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;text-align:left;',
      'border:0.5px solid var(--dsw-alias-border-l3);border-radius:10px;background:var(--dsw-alias-bg-layer-1);',
      'color:inherit;font:inherit;}',
      '.st-row:hover{border-color:var(--dsw-alias-border-l2);}',
      '.st-row.is-selected{border-color:var(--dsw-alias-brand-primary);}',
      '.st-row.is-marked{background:var(--dsw-alias-state-warn-tertiary);border-color:var(--dsw-alias-state-warn-primary);box-shadow:inset 3px 0 0 var(--dsw-alias-state-warn-primary);}',
      '.st-row.is-marked:hover{border-color:var(--dsw-alias-state-warn-primary);}',
      '.st-row-star{appearance:none;flex:0 0 auto;border:0;background:transparent;padding:2px 3px;font-size:16px;',
      'line-height:1;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
      '.st-row-star[aria-pressed="true"]{color:var(--dsw-alias-state-warn-primary);}',
      '.st-row-star:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;border-radius:6px;}',
      '.st-row-open{display:flex;flex:1;min-width:0;padding:4px 2px;border:0;background:transparent;',
      'color:inherit;font:inherit;text-align:left;cursor:pointer;}',
      '.st-row-open:disabled{opacity:.6;cursor:default;}',
      '.st-row-open:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;border-radius:6px;}',
      '.st-mark-filter{display:inline-flex;align-items:center;gap:5px;margin-left:auto;font-size:12px;cursor:pointer;}',
      '.st-row-main{display:flex;flex:1;flex-direction:column;gap:1px;min-width:0;}',
      '.st-row-title{font-size:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.st-archived{display:inline-block;margin-left:6px;padding:0 6px;border:0.5px solid var(--dsw-alias-border-l2);',
      'border-radius:999px;font-size:10px;font-weight:400;color:var(--dsw-alias-label-secondary);vertical-align:1px;}',
      '.st-row-meta{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap;}',
      '.st-row-cwd{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap;}',
      '.st-row-action{flex:0 0 auto;padding:4px 10px;border:0.5px solid var(--dsw-alias-border-l2);',
      'border-radius:8px;background:var(--dsw-alias-bg-layer-2);font-size:12px;font:inherit;cursor:pointer;}',
      '.st-row-action:disabled{opacity:.6;cursor:default;}',
      '.st-empty{display:flex;flex-direction:column;gap:6px;padding:28px 0;',
      'color:var(--dsw-alias-label-secondary);font-size:13px;}',
      '.st-hint{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.st-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}',
      'a.st-button{text-decoration:none;}',
      '.st-preview{display:flex;flex-direction:column;overflow:hidden;border:0.5px solid var(--dsw-alias-border-l3);',
      'border-radius:10px;background:var(--dsw-alias-bg-layer-1);}',
      '.st-preview-head{display:flex;align-items:center;gap:8px;padding:8px 10px;',
      'border-bottom:0.5px solid var(--dsw-alias-border-l3);}',
      '.st-preview-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      'font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.st-frame{display:block;width:100%;height:70vh;min-height:420px;border:0;background:var(--dsw-alias-bg-base);}',
      '.st-note{margin:0;font-size:12px;color:var(--dsw-alias-state-warn-primary);}',
      '.st-row-meta.is-bad{color:var(--dsw-alias-state-error-primary);}',
      '@media (max-width: 767px){.st-content{padding-inline:20px;}}',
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
      throw new Error(message)
    }

    /** "n turns" with the singular form for one. */
    function statText(t, count, singularKey, pluralKey) {
      return `${count} ${t(count === 1 ? singularKey : pluralKey)}`
    }

    function formatSize(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return ''
      if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      return `${Math.max(1, Math.round(bytes / 1024))} KB`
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

    /** Sidebar entry glyph: a three-station timeline. */
    function TraceIcon({ size }) {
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
        h('path', { d: 'M4.5 6.5h15M4.5 12h15M4.5 17.5h9' }),
        h('circle', { cx: '7.5', cy: '6.5', r: '1.6', fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: '12.5', cy: '12', r: '1.6', fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: '9.5', cy: '17.5', r: '1.6', fill: 'currentColor', stroke: 'none' }),
      )
    }

    /**
     * Render the trace panel: search, the recent-session list, and the generated
     * report's path and actions.
     * @param props - slot runtime props plus locale-bound `t`.
     */
    function TracePage(props) {
      const t = typeof props.t === 'function' ? props.t : key => key
      const pickDirectory = props.pickDirectory
      const [sessions, setSessions] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [listError, setListError] = React.useState(null)
      const [query, setQuery] = React.useState('')
      const [source, setSource] = React.useState('dsh')
      const [archiveScope, setArchiveScope] = React.useState('all')
      const [onlyMarked, setOnlyMarked] = React.useState(false)
      const [busyId, setBusyId] = React.useState(null)
      const [result, setResult] = React.useState(null)
      const [actionError, setActionError] = React.useState(null)
      const [copied, setCopied] = React.useState(false)
      const [previewOpen, setPreviewOpen] = React.useState(false)
      const [opened, setOpened] = React.useState(false)
      const openedTimer = React.useRef(null)
      const alive = React.useRef(true)
      const copyTimer = React.useRef(null)
      const resultCard = React.useRef(null)
      const banner = React.useRef(null)
      const busy = React.useRef(null)
      const loadSeq = React.useRef(0)
      const sourceRef = React.useRef('dsh')

      const load = async (nextSource = source, nextScope = archiveScope) => {
        const seq = loadSeq.current + 1
        loadSeq.current = seq
        sourceRef.current = nextSource
        setLoading(true)
        setListError(null)
        try {
          const body = await callJson('/list', { limit: LIST_LIMIT, source: nextSource, archived: nextScope })
          if (alive.current && seq === loadSeq.current) {
            setSessions(Array.isArray(body.sessions) ? body.sessions : [])
          }
        } catch (error) {
          if (alive.current && seq === loadSeq.current) {
            setSessions(null)
            setListError(error instanceof Error ? error.message : String(error))
          }
        } finally {
          if (alive.current && seq === loadSeq.current) setLoading(false)
        }
      }

      const switchSource = (next) => {
        if (next === source) return
        sourceRef.current = next
        setSource(next)
        setSessions(null)
        setResult(null)
        setPreviewOpen(false)
        setActionError(null)
        setCopied(false)
        setOpened(false)
        void load(next)
      }

      const switchScope = (next) => {
        if (next === archiveScope) return
        setArchiveScope(next)
        setSessions(null)
        setResult(null)
        setPreviewOpen(false)
        setActionError(null)
        void load(source, next)
      }

      React.useEffect(() => {
        alive.current = true
        void load()
        return () => {
          alive.current = false
          if (copyTimer.current !== null) clearTimeout(copyTimer.current)
          if (openedTimer.current !== null) clearTimeout(openedTimer.current)
        }
      }, [])

      React.useEffect(() => {
        const onMessage = (event) => {
          const data = event.data
          if (!data || data.type !== 'session-trace/highlight') return
          if (data.source !== 'dsh' && data.source !== 'codex') return
          if (typeof data.id !== 'string' || typeof data.key !== 'string') return
          void callJson('/highlight', { source: data.source, id: data.id, key: data.key, on: data.on === true }, 'POST').catch(() => {})
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [])

      React.useEffect(() => {
        if (result !== null && resultCard.current !== null) resultCard.current.scrollIntoView({ block: 'nearest' })
      }, [result])

      React.useEffect(() => {
        if (actionError !== null && banner.current !== null) banner.current.scrollIntoView({ block: 'nearest' })
      }, [actionError])

      const generate = async (session) => {
        if (busy.current !== null) return
        const requestSource = source
        busy.current = session.id
        setBusyId(session.id)
        setActionError(null)
        setCopied(false)
        setOpened(false)
        try {
          const body = await callJson('/save', { id: session.id, source: requestSource }, 'POST')
          if (!alive.current || sourceRef.current !== requestSource) return
          setResult(body)
        } catch (error) {
          if (alive.current && sourceRef.current === requestSource) {
            setActionError(error instanceof Error ? error.message : String(error))
          }
        } finally {
          busy.current = null
          if (alive.current) setBusyId(null)
        }
      }

      const toggleSessionMark = async (session) => {
        const next = session.marked !== true
        setSessions(current => current === null ? current : current.map(item => item.id === session.id ? { ...item, marked: next } : item))
        setActionError(null)
        try {
          await callJson('/mark-session', { source, id: session.id, on: next }, 'POST')
        } catch (error) {
          setSessions(current => current === null ? current : current.map(item => item.id === session.id ? { ...item, marked: !next } : item))
          if (alive.current) setActionError(error instanceof Error ? error.message : String(error))
        }
      }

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
          anchor.download = result.path.split('/').pop() || 'trajectory.html'
          anchor.click()
          setTimeout(() => { URL.revokeObjectURL(url) }, 30000)
        } catch (error) {
          if (alive.current) setActionError(error instanceof Error ? error.message : String(error))
        }
      }

      const saveAs = async () => {
        if (result === null || busy.current !== null || typeof pickDirectory !== 'function') return
        setActionError(null)
        try {
          const picked = await pickDirectory()
          if (picked === null || picked === undefined) return
          if (picked.ok !== true) {
            throw new Error(picked.error && picked.error.message ? picked.error.message : t('pickerFailed'))
          }
          if (picked.value === null || picked.value === undefined) return
          const body = await callJson('/save-as', { path: result.path, dir: picked.value }, 'POST')
          if (!alive.current) return
          setResult(previous => (previous === null ? previous : { ...previous, path: body.path }))
          setCopied(false)
          setPreviewOpen(false)
        } catch (error) {
          if (alive.current) setActionError(error instanceof Error ? error.message : String(error))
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
          if (alive.current) setActionError(error instanceof Error ? error.message : String(error))
        }
      }

      const needle = query.trim().toLowerCase()
      const rows = (sessions ?? []).filter((session) => {
        if (onlyMarked && session.marked !== true) return false
        if (needle === '') return true
        return `${session.title ?? ''} ${session.id ?? ''} ${session.cwd ?? ''}`.toLowerCase().includes(needle)
      })

      const stats = result && result.stats ? result.stats : null
      const normalizeId = value => String(value ?? '').replace(/^session-/, '')
      const selected = result ? normalizeId(result.sessionId) : null
      const listBody = (() => {
        if (listError !== null) {
          return h('div', { className: 'st-empty', role: 'alert' },
            h('span', null, t('errorDetail', { label: t('loadError'), message: listError })),
            h('button', { type: 'button', className: 'st-button', onClick: () => { void load() } }, t('retry')),
          )
        }
        if (loading && sessions === null) {
          return h('div', { className: 'st-empty', role: 'status' }, t('loading'))
        }
        if (rows.length === 0) {
          return h('div', { className: 'st-empty', role: 'status' },
            h('span', null, needle === '' ? t('empty') : t('noMatches')))
        }
        return h('ul', { className: 'st-rows', 'aria-busy': busyId !== null },
          rows.map((session) => {
            const title = session.title || t('untitled')
            const meta = session.error
              ? `${t('broken')} · ${session.error}`
              : t('meta', {
                turns: statText(t, session.turns ?? 0, 'stats.turn', 'stats.turns'),
                size: formatSize(session.size),
                time: formatTime(session.updated),
              })
            const className = ['st-row', selected === normalizeId(session.id) ? 'is-selected' : '', session.marked === true ? 'is-marked' : ''].filter(Boolean).join(' ')
            return h('li', { key: session.id },
              h('div', { className },
                h('button', {
                  type: 'button',
                  className: 'st-row-star',
                  'aria-pressed': session.marked === true,
                  'aria-label': session.marked === true ? t('unmarkSession') : t('markSession'),
                  title: session.marked === true ? t('unmarkSession') : t('markSession'),
                  onClick: () => { void toggleSessionMark(session) },
                }, session.marked === true ? '★' : '☆'),
                h('button', {
                  type: 'button',
                  className: 'st-row-open',
                  disabled: busyId !== null,
                  'aria-label': `${t('generate')}: ${title} · ${meta}`,
                  onClick: () => { void generate(session) },
                },
                  h('span', { className: 'st-row-main' },
                    h('span', { className: 'st-row-title' }, title,
                      session.archived ? h('span', { className: 'st-archived' }, t('archived')) : null),
                    h('span', { className: ['st-row-meta', session.error ? 'is-bad' : ''].filter(Boolean).join(' ') }, meta),
                    session.cwd ? h('span', { className: 'st-row-cwd' }, session.cwd) : null,
                  ),
                ),
                h('button', {
                  type: 'button',
                  className: 'st-row-action',
                  disabled: busyId !== null,
                  onClick: () => { void generate(session) },
                }, busyId === session.id ? t('generating') : t('generate')),
              ))
          }))
      })()

      return h('section', { className: 'st-page', 'aria-label': t('title') },
        h('style', null, STYLE),
        h('div', { className: 'st-scroll' },
          h('div', { className: 'st-content' },
            h('header', { className: 'st-heading' },
              h('h1', { className: 'st-title' }, t('title')),
              h('p', { className: 'st-subtitle' }, t('subtitle')),
            ),
            h('div', { className: 'st-toolbar' },
              source === 'codex' && h('div', { className: 'st-seg', role: 'group', 'aria-label': t('scopeLabel') },
                h('button', { type: 'button', className: archiveScope === 'all' ? 'is-on' : '', 'aria-pressed': archiveScope === 'all', disabled: busyId !== null, onClick: () => { switchScope('all') } }, t('scopeAll')),
                h('button', { type: 'button', className: archiveScope === 'live' ? 'is-on' : '', 'aria-pressed': archiveScope === 'live', disabled: busyId !== null, onClick: () => { switchScope('live') } }, t('scopeLive')),
                h('button', { type: 'button', className: archiveScope === 'archived' ? 'is-on' : '', 'aria-pressed': archiveScope === 'archived', disabled: busyId !== null, onClick: () => { switchScope('archived') } }, t('scopeArchived')),
              ),
              h('div', { className: 'st-seg', role: 'group', 'aria-label': t('sourceLabel') },
                h('button', { type: 'button', className: source === 'dsh' ? 'is-on' : '', 'aria-pressed': source === 'dsh', disabled: busyId !== null, onClick: () => { switchSource('dsh') } }, t('sourceDsh')),
                h('button', { type: 'button', className: source === 'codex' ? 'is-on' : '', 'aria-pressed': source === 'codex', disabled: busyId !== null, onClick: () => { switchSource('codex') } }, t('sourceCodex')),
              ),
              h('div', { className: 'st-search' },
                h('input', {
                  type: 'search',
                  placeholder: t('searchPlaceholder'),
                  'aria-label': t('searchLabel'),
                  value: query,
                  onChange: event => { setQuery(event.target.value) },
                }),
              ),
              h('button', { type: 'button', className: 'st-button', onClick: () => { void load() }, disabled: loading || busyId !== null }, t('refresh')),
            ),
            actionError !== null && h('div', { className: 'st-banner', role: 'alert', ref: banner },
              t('errorDetail', { label: t('actionFailed'), message: actionError })),
            result !== null && h('div', { className: 'st-result', ref: resultCard },
              h('span', { className: 'st-sr', role: 'status', 'aria-live': 'polite' },
                t('generatedAnnounce', { title: result.title || t('untitled'), path: result.path })),
              h('div', { className: 'st-result-head' },
                h('h2', null, result.title || t('untitled')),
                h('span', { className: 'st-badge' }, t('resultTitle')),
              ),
              stats !== null && h('div', { className: 'st-stats' },
                h('span', null, statText(t, stats.turns, 'stats.turn', 'stats.turns')),
                h('span', null, statText(t, stats.steps, 'stats.step', 'stats.steps')),
                h('span', null, statText(t, stats.toolCalls, 'stats.tool', 'stats.tools')),
                h('span', { className: stats.errors > 0 ? 'is-bad' : undefined }, statText(t, stats.errors, 'stats.error', 'stats.errors')),
                h('span', { className: stats.warnings > 0 ? 'is-bad' : undefined }, statText(t, stats.warnings, 'stats.warning', 'stats.warnings')),
              ),
              stats !== null && stats.truncatedTail === true && h('p', { className: 'st-note' }, t('truncated')),
              h('div', { className: 'st-path-row' },
                h('code', { className: 'st-path', title: result.path }, result.path),
                h('button', { type: 'button', className: 'st-button', onClick: () => { void copyPath(result.path) } },
                  copied ? t('copied') : t('copy')),
                h('span', { className: 'st-sr', role: 'status', 'aria-live': 'polite' }, copied ? t('copied') : ''),
              ),
              h('div', { className: 'st-actions' },
                h('button', {
                  type: 'button',
                  className: 'st-button is-emphasis',
                  'aria-expanded': previewOpen,
                  onClick: () => { setActionError(null); setPreviewOpen(value => !value) },
                }, previewOpen ? t('closePreview') : t('open')),
                h('button', { type: 'button', className: 'st-button', onClick: () => { void openInSystem() } },
                  opened ? t('openedSystem') : t('openSystem')),
                h('button', { type: 'button', className: 'st-button', onClick: () => { void downloadReport() } }, t('download')),
                typeof pickDirectory === 'function' && h('button', { type: 'button', className: 'st-button', onClick: () => { void saveAs() } }, t('saveAs')),
                h('button', {
                  type: 'button',
                  className: 'st-button',
                  disabled: busyId !== null,
                  onClick: () => {
                    const session = (sessions ?? []).find(item => normalizeId(item.id) === normalizeId(result.sessionId))
                    void generate(session ?? { id: result.sessionId })
                  },
                }, busyId !== null ? t('generating') : t('regenerate')),
              ),
            ),
            result !== null && previewOpen && h('div', { className: 'st-preview' },
              h('div', { className: 'st-preview-head' },
                h('span', { className: 'st-preview-title' }, result.title || t('untitled')),
                h('button', { type: 'button', className: 'st-button', onClick: () => { setPreviewOpen(false) } }, t('closePreview')),
              ),
              h('iframe', {
                key: `${result.path}:${stats !== null ? stats.records : ''}:${stats !== null ? stats.bytes : ''}`,
                className: 'st-frame',
                title: result.title || t('untitled'),
                sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
                src: routeUrl('/preview', { path: result.path }).toString(),
              }),
            ),
            h('div', { className: 'st-list-head' },
              sessions !== null && h('span', null, t('count', { shown: rows.length, total: sessions.length })),
              h('label', { className: 'st-mark-filter' },
                h('input', { type: 'checkbox', checked: onlyMarked, onChange: event => { setOnlyMarked(event.target.checked) } }),
                t('onlyMarked'),
              ),
            ),
            listBody,
            h('p', { className: 'st-hint' }, t('hint')),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale', 'remote'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'session-trace: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({
            pickDirectory: () => ctx.remote.directoryPicker.pick(),
          }),
        }, TracePage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          locale: NS,
          label: () => t('panel'),
        }, TraceIcon))
      },
    }
  },
})
