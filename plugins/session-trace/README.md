# Session trace / 会话轨迹

Adds a **Session trace** entry to the left sidebar. Pick a recent session and render its local log into a standalone HTML report. Two sources are supported: **DSH** (DeepSeek Harness v4 logs, producing the same report the `session-trace` skill writes) and **Codex** (Codex CLI/Desktop rollouts under `$CODEX_HOME/sessions` and `$CODEX_HOME/archived_sessions`, plain `.jsonl` or compressed `.jsonl.zst`).

## Use

1. Click **Session trace** in the middle of the left sidebar, below **Schedules**.
2. Choose the source with the **DSH** / **Codex** switch. For Codex, an archive-scope switch offers **All / Active / Archived**; archived rows carry an **Archived** badge. Then find the session — filter by title, id, or working directory, or press **Refresh** to re-read the list.
3. Press **Generate** on a row: the Host parses the log under `$DSH_HOME/sessions`, writes the file, and the panel shows the counts (turns / steps / tool calls / errors / non-zero exits) and the absolute path.
4. The report opens in a **conversation view** — user messages on the right, assistant messages, reasoning, and tool cards on the left, grouped by turn with step separators; a **对话 / 时间线** switch keeps the original ledger layout available. **Open preview** reads the saved file inside the panel, in a sandboxed frame served by the plugin's preview route. **Open in system browser** hands the same file to the OS default handler, **Download HTML** saves it through the browser download manager, **Save as…** copies the report into a directory you choose in the native dialog, and **Copy path** puts its absolute path on the clipboard. A directory chosen through Save as… stays previewable for this plugin life.

## Highlights

Each turn header has a **☆ 标记有效 / ★ 有效** button. Marking a turn adds a green left border and a `有效` badge, and the top bar counts highlighted turns; **只看有效** filters the report to them.

Marks are stored by the Host in `$DSH_HOME/session-trace/highlights.json` per source and session, so a regenerated report keeps them and a downloaded copy contains them. Toggling inside the panel's preview (served by the Host) persists immediately; toggling inside a downloaded `file://` copy only updates that browser's localStorage until the report is regenerated.

## Where files go

- First choice: `trajectories/<short id>-trajectory.html` in the session workspace, matching the skill CLI.
- When that directory is not a registered workspace or is not writable, the report falls back to `$DSH_HOME/trajectories/` (default `~/.dsh/trajectories/`). Codex sessions usually live outside any DSH workspace, so their reports normally go to `~/.dsh/trajectories/`.

## Implementation

| File | Purpose |
| --- | --- |
| `index.js` | Host half: registers the `/session-trace` read routes (`list`, `report`, `preview`) and the exact POST routes `/session-trace/save`, `/session-trace/save-as`, and `/session-trace/open`; `source=dsh\|codex` selects the log format. |
| `trace-render.js` | The renderer ported from the `session-trace` skill: splits zstd frames, parses JSONL, builds the model, and emits the HTML. Running it directly keeps the original CLI. |
| `highlights.js` | Stores per-session turn highlights in `$DSH_HOME/session-trace/highlights.json` and defines the stable turn key used by the report. |
| `codex-render.js` | Codex source: lists rollouts under `$CODEX_HOME/sessions` and `$CODEX_HOME/archived_sessions`, converts a rollout into the shared trace model (turns from `task_started`/`task_complete`, steps from token-usage boundaries, subagent answers from `agent_message`), and reuses the same report renderer. |
| `client.js` | Browser half: the `sidebar.panellist` entry and its `main` panel with the list, filter, generation, and preview. |
| `cordis.patch.yml` | Inserts the `session-trace` row. |

The Host writes reports to local disk. Every route passes the composition's browser-trust fence before anything else: a cross-site or DNS-rebound caller gets 403, and a caller without this app's session cookie gets 401, so the routes serve the running app only. `save` is a POST, writes only under a registered workspace's `trajectories/` or `$DSH_HOME/trajectories/`, and accepts no arbitrary path; `id` must name a session, not a file. `open` is a fenced POST too, and hands only a validated report file to the OS default handler (`open` / `explorer.exe` / `xdg-open`). `save-as` is a fenced POST whose target directory comes from the user's native picker; the Host copies only an existing report file into it, remembers that directory for preview/open, and accepts no other target. Both `report` and `preview` serve with `Content-Security-Policy: sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox`, so the report's inline script runs without access to this app's origin storage or cookies. `preview` accepts only `*-trajectory.html` files under those same report directories. Because the cookie is `SameSite=Strict`, opening `/report` from another site returns 401; open reports from this panel.

## Limitations

- v4 session logs only; the compressed `session.v4.jsonl.zstd` framing is detected automatically, an uncompressed v4 JSONL log also works, and a non-v4 log returns a clear error. Subagent closing messages (`source.kind: subagent-settled`) and inter-agent relays (`agent-message`) are rendered as agent bubbles labelled with the sender, matching the Codex subagent answers; a subagent's own tool calls stay in its separate session log and are not merged into the parent report.
- The in-panel preview runs the report in a sandboxed frame. **Download HTML** saves the same file through the browser download manager. **Open in system browser** asks the Host to hand the saved file to the OS handler; the app shell itself blocks new windows, so there is no 'open in new tab' action.
- The route is registered only on a Host with a Web server; without one the plugin stays inactive.
- The in-panel preview serves the exact file that was written, so it matches the saved file.
- `trace-render.js` is a copy of the `session-trace` skill's renderer script (`render-trace.mjs`); when that script changes, port the change here too.
- Codex rollouts are read heuristically: reasoning that exists only as `encrypted_content` has no visible text, Codex-injected context blocks (environment, instructions, plugins, skills, IDE context, referenced conversations) are marked synthetic and hidden by the report's **系统注入** toggle, and older rollouts without tool records simply show none. Subagent answers (`response_item:agent_message`, such as a reviewer's findings) appear as their own bubbles labelled with the agent name; a subagent's own tool calls are not reconstructed.

---

# 会话轨迹

在 DeepSeek Harness 左侧栏添加「会话轨迹」入口：选择一个近期会话，把它的本地日志渲染成单文件 HTML 轨迹。支持两种来源：**DSH**（DeepSeek Harness v4 会话日志，产出与 `session-trace` 技能一致）和 **Codex**（`$CODEX_HOME/sessions` 与 `$CODEX_HOME/archived_sessions` 下的 Codex CLI/Desktop rollout，支持 `.jsonl` 与压缩的 `.jsonl.zst`）。

## 使用

1. 点击左侧栏中部的「会话轨迹」图标（在「自动化任务 / Schedules」下方）。
2. 用 **DSH / Codex** 开关选择来源；Codex 来源下还有一个「全部 / 未归档 / 已归档」范围开关，归档会话带「已归档」标记。然后在列表里找到目标会话——可以按标题、会话 ID 或工作目录筛选，点「刷新」重新读取。
3. 点某一行右侧的「生成轨迹」：Host 端解析 `$DSH_HOME/sessions` 下的日志并写入文件，面板显示状态统计（轮 / 步 / 工具调用 / 错误 / 非零退出）和文件绝对路径。
4. 报告默认是**对话视图**——用户消息在右、助手消息/思考/工具卡片在左，按轮分组并带步骤分隔线；顶部 **对话 / 时间线** 开关可切回原来的列表视图。「打开预览」在面板内的沙箱 iframe 里读取刚写入的文件（由插件的预览路由提供）；「用系统浏览器打开」把同一文件交给系统默认处理程序；「下载 HTML」通过浏览器下载管理器保存文件；「另存到…」把报告复制到你用系统对话框选择的目录；「复制路径」把绝对路径放进剪贴板。通过「另存到…」选择的目录在本次插件生命周期内仍可预览。

## 高亮

每个轮次标题上有「☆ 标记有效 / ★ 有效」按钮。标记后该轮出现绿色左边框和「有效」徽标，顶部统计显示有效轮数，配合「只看有效」可以只查看这些轮次。

标记由 Host 保存在 `$DSH_HOME/session-trace/highlights.json`（按来源和会话区分），重新生成报告时会带上，下载的副本也包含。在面板预览（由 Host 提供）里切换会立即持久化；在下载的 `file://` 副本里切换只写入该浏览器的 localStorage，重新生成后才落到文件。

## 文件位置

- 优先写入该会话工作区下的 `trajectories/<短 ID>-trajectory.html`，与技能 CLI 的输出位置一致。
- 会话工作目录不是已注册工作区（或目录不可写）时，退回 `$DSH_HOME/trajectories/`（默认 `~/.dsh/trajectories/`）。Codex 会话通常不在任何 DSH 工作区内，因此报告一般写到 `~/.dsh/trajectories/`。

## 实现

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半：注册 `/session-trace` 读取路由（`list`、`report`、`preview`）与精确的 POST 路由 `/session-trace/save`、`/session-trace/open`。 |
| `trace-render.js` | 从 `session-trace` 技能脚本移植的渲染库：拆 zstd 帧、解析 JSONL、构建模型并生成 HTML；直接运行时保留原 CLI 行为。 |
| `codex-render.js` | Codex 来源：扫描 `$CODEX_HOME/sessions` 与 `$CODEX_HOME/archived_sessions`、把 rollout 转成共享轨迹模型（轮来自 `task_started`/`task_complete`，步按 token 使用边界划分，子代理答复来自 `agent_message`），复用同一个报告渲染器。 |
| `client.js` | 浏览器半：注册 `sidebar.panellist` 入口和对应的 `main` 面板，负责列表、筛选、生成与预览。 |
| `cordis.patch.yml` | 插入插件行 `session-trace`。 |

Host 端把渲染结果写在本地磁盘上。所有路由先经过组合的浏览器信任栅栏：跨站或 DNS rebinding 请求得到 403，没有本应用会话 Cookie 的请求得到 401，因此只服务于正在运行的应用。`save` 是 POST，仅向已注册工作区的 `trajectories/` 目录或 `$DSH_HOME/trajectories/` 写入，不接受任意路径；`id` 必须是会话名而不是文件路径。`open` 同样是受栅栏保护的 POST，只把校验通过的报告文件交给系统默认处理程序（`open` / `explorer.exe` / `xdg-open`）。`save-as` 也是受栅栏保护的 POST，目标目录来自用户的系统目录选择器；Host 只复制已存在的报告文件，并记住该目录用于预览/打开，不接受其他目标。`report` 与 `preview` 都以 `Content-Security-Policy: sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox` 返回，脚本可运行但不能访问本应用的源存储与 Cookie；`preview` 只接受上述报告目录下 `*-trajectory.html` 形式的文件。Cookie 为 `SameSite=Strict`，从其他站点直接打开 `/report` 会得到 401，请从面板打开。

## 限制

- DSH 只支持 v4 会话日志；`session.v4.jsonl.zstd` 的压缩帧会自动识别，未压缩的 v4 JSONL 也能渲染，非 v4 日志会返回明确错误。子代理收尾消息（`source.kind: subagent-settled`）和代理间转达（`agent-message`）会渲染为带发送者名称的代理气泡，与 Codex 的子代理答复一致；子代理自己的工具调用仍保存在独立会话日志中，不会合并进父会话报告。
- Codex rollout 采用启发式解析：只存在 `encrypted_content` 的推理没有可见文本；Codex 注入的上下文块（environment / instructions / plugins / skills / IDE 上下文 / 引用对话）标记为「系统注入」并在报告中默认隐藏；没有工具记录的旧 rollout 只显示消息。子代理答复（`response_item:agent_message`，例如 reviewer 的审查结论）会以独立气泡显示并标注代理名；子代理自己的工具调用不重建。
- 面板内预览在沙箱 iframe 中运行报告；「下载 HTML」通过浏览器下载管理器保存同一文件；「用系统浏览器打开」由 Host 把保存好的文件交给系统处理程序。应用外壳本身拦截新窗口，因此不提供「新标签页打开」。
- 本机路由只在 Web GUI 的 Host 上注册；没有 Web 服务的组合下插件不激活。
- 面板内预览读取刚刚写入的同一个文件，因此预览与保存的文件一致。
