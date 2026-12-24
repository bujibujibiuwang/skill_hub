# My Skill Hub

统一维护个人 Agent Skills 的 Git 仓库。

## Skill 导航

| Skill | 分类 | 适用场景 | 来源 |
|---|---|---|---|
| [algorithm-explanation](skills/algorithm-explanation/SKILL.md) | algorithm-documentation | 将需求、代码、公式、模型结果整理成可评审、可追溯的算法说明文档 | 历史对话与既有说明材料提炼 |
| [business-algorithm-visualizer](skills/business-algorithm-visualizer/SKILL.md) | business-communication | 将供应链、物流、库存、路由、分货、预测和优化逻辑转成业务可理解的图示与解释 | `/Users/zoeywang/Documents/Codex/2026-11-09/referenced-chatgpt-conversation-this-is-an/outputs/business-algorithm-visualizer` |
| [doc-zoey-guidelines](skills/doc-zoey-guidelines/SKILL.md) | documentation | 维护需求、设计、开发、实验和接口文档；按日期记录算法效果实验并闭环到设计 | 作者维护 |
| [karpathy-guidelines](skills/karpathy-guidelines/SKILL.md) | coding | 减少 LLM 编码常见错误：先想再做、最小实现、外科手术式改动、可验证目标 | Karpathy 公开观察（MIT） |
| [session-context-learner](skills/session-context-learner/SKILL.md) | session-learning | 从 Codex/DeepSeek 会话提炼 code/doc/design/test 四类经验并生成 HTML 报告 | 作者维护 |
| [session-trace](skills/session-trace/SKILL.md) | session-observability | 把 DSH 会话渲染成单文件、可交互的 HTML 轨迹 | 作者维护 |
| [test-zoey-guidelines](skills/test-zoey-guidelines/SKILL.md) | testing | 编写、执行和审查验证时的通用准则：通过标准、验证层次、行为用例、证据纪律与独立审查 | 作者维护 |

## Agents

| Agent | 位置 | 说明 | 来源 |
|---|---|---|---|
| [reviewer](agents/reviewer.toml) | `agents/reviewer.toml` | 核查执行代理是否遵守项目编码、文档和测试规范，独立验证算法设计与端到端正确性 | `/Users/zoeywang/Desktop/starbucks/allocation/.codex/agents/reviewer.toml` |

Agents 以 Codex 自定义 Agent 的 TOML 文件维护，原始来源保持不变；通过符号链接接入使用位置：

```bash
# 全局可用（若 ~/.codex/agents 已有其他 Agent，改为逐文件链接 reviewer.toml）
ln -s "$PWD/agents" ~/.codex/agents

# 让某个项目直接使用 hub 中的 Agent（先确认原 .codex/agents 已备份）
ln -s "$PWD/agents" /path/to/project/.codex/agents
```

## 常用命令

```bash
python3 scripts/skill-manager.py validate
python3 scripts/skill-manager.py search algorithm
python3 scripts/skill-manager.py scan ~/.codex/skills ~/.claude/skills
python3 scripts/skill-manager.py conflicts ~/.codex/skills ~/.claude/skills
python3 scripts/skill-manager.py install business-algorithm-visualizer
python3 scripts/skill-manager.py install algorithm-explanation
python3 scripts/skill-manager.py install test-zoey-guidelines
python3 -m unittest discover -s tests -v
```

全局安装采用 symlink，目标根目录为 `~/.codex/skills`、`~/.dsh/skills`、`~/.claude/skills`，不会覆盖已有目录。

## 维护规范

请先阅读 [AGENTS.md](AGENTS.md)，再修改 Skill 或索引。历史盘点见 [reports/inventory-2026-11-13.md](reports/inventory-2026-11-13.md)。
