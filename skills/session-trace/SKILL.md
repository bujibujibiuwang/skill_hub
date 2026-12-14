---
name: session-trace
description: 把 DeepSeek Harness 会话（按 session id）渲染成单文件、可交互的 HTML 轨迹，含轮次、步骤、思考、工具调用与结果、耗时和错误。用于可视化、复盘或分享某个 DSH 会话，尤其是 Trace Insight 插件不可用或太慢时。
---

# 会话轨迹渲染

`render-trace.mjs` 读取 `$DSH_HOME/sessions` 下的 v4 会话日志（多帧 zstd），生成零外部依赖的单文件 HTML，默认写入当前 workspace 的 `trajectories/<短id>-trajectory.html`。

## 输入

- session id：完整 `session-<uuid>`、唯一前缀（如 `144ffdcf`），或会话目录 / `session.v4.jsonl.zstd` 路径。
- 不知道 id 时先列出最近会话：加 `--list`（可配 `--limit N`）。

## 运行

```sh
"$DSH_NODE_EXECUTABLE" .dsh/skills/session-trace/scripts/render-trace.mjs <session-id> [--out <file>] [--open] [--max-chars 30000]
```

- `$DSH_NODE_EXECUTABLE` 在 DSH 工具 shell 中可用；机器上有 Node >= 23.8 时也可直接用 `node`。
- 只读取会话日志，只写入 workspace，不安装任何依赖。
- `--max-chars` 控制单条消息/结果的嵌入上限（默认 30000），长会话可用更小值控制文件大小。
- `--open` 用默认浏览器打开生成的文件；不加时把打印出的绝对路径交给用户。

## 输出

脚本打印 `session / title / stats / html` 四行；`--json` 输出机器可读摘要。页面内置：

- 搜索（按 `/` 聚焦）、只看错误、按工具过滤、全部展开/收起、轮次导航；
- 思考块与长结果默认折叠，错误结果自动展开并标红；非零退出码以琥珀色标出，并计入「只看失败/警告」。
- 系统注入消息（runtime context、skill catalog 等）默认隐藏，可勾选显示。

生成后确认文件存在再汇报。需要直接展示时，把绝对路径给用户，或用 `present` 呈现该 HTML 文件。

## 注意

- 只支持 v4 会话格式（`session.v4.jsonl.zstd`）；找不到会话或格式不符时脚本会给出明确报错。
- 正在运行的会话可能还有未写完的尾部帧，脚本会忽略并继续。
- 本项目通过 workspace 根目录的 `.dsh/skills` 发现该 skill；若目录里没有，确认文件在 `.dsh/skills/session-trace/SKILL.md`，并重新开始一轮对话。
- 生成的 `trajectories/` 已在 `.gitignore` 中忽略，不会进入版本库。
