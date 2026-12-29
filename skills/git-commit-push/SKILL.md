---
name: git-commit-push
description: 安全提交并推送本轮代码改动。扫描当前工作区变更，按项目 AGENTS.md 执行验证，只暂存本轮相关文件，生成 commit message，展示计划并在用户确认后执行 commit 和 push。用于用户要求提交、commit、push 或保存本轮改动时；不用于代码审查或冲突解决。
metadata:
  short-description: 验证后只提交本轮改动并推送
---

# 安全提交与推送

先验证，再准备计划，得到确认，最后提交和推送。默认只处理本轮任务相关文件。

## 硬性规则

- 用户确认前不执行 `git add`、`git commit`、`git push`。
- 只显式暂存本轮文件；默认不用 `git add -A`、`git add .`、`git add -u`。用户明确要求提交全部改动时，先列出完整清单并确认，再按清单逐个暂存。
- 验证失败、文件范围不清、暂存区有冲突内容或发现敏感文件时，停止并询问。
- 不跳过 commit hooks，不 force push，不自动 rebase 或 merge，不改写已有提交。

## 1. 确认仓库与范围

- 确认仓库、当前分支、远端和上游：`git rev-parse --show-toplevel`、`git branch --show-current`、`git status --short --branch`。
- 查看变更和提交风格：`git diff --stat`、`git diff --cached --stat`、`git log -5 --oneline`。
- 本轮文件等于本次会话中修改或新增、且属于当前请求的文件。工作区里其他未提交改动属于用户，不默认纳入；无法区分时列出文件并询问。
- 本轮改动与既有改动混在同一文件时，不能整文件暂存；使用 `git add -p -- <path>` 分块选择，或先请用户处理。
- 暂存区已有内容时单独列出，询问是否随本次提交；不要清空或覆盖用户已有暂存。需要排除已有暂存内容时，停止并请用户先处理，不擅自 unstage。
- 如果不在仓库中，或 merge、rebase、cherry-pick 正在进行，停止并说明。detached HEAD 或没有远端时也要说明，不要自行修复。
- 检查待提交文件是否包含 `.env`、密钥、凭据、临时文件或不应提交的生成物；发现后停止并向用户确认。

## 2. 先验证

- 阅读项目 `AGENTS.md` 和项目约定，逐项执行与本轮改动相关的验证。失败、跳过、未执行的检查分别报告，不能把未跑的检查写成通过。
- 本 skill_hub 的核心检查是 `skill-manager` 的 scan、validate 和单元测试；`scan` 需要传入扫描根目录：

  ```sh
  python3 scripts/skill-manager.py scan skills
  python3 scripts/skill-manager.py validate
  python3 -m unittest discover -s tests -v
  ```

- 项目没有定义验证命令时，运行与本轮改动直接相关的测试，并在计划中说明未覆盖的检查。
- 验证失败立即停止，不进入提交计划。

## 3. 生成提交信息

- 根据 diff 和最近提交风格写 commit message：沿用仓库的语言和格式；若仓库使用 Conventional Commits，则沿用其中的前缀。
- subject 说明本次改了什么；需要时用正文说明原因和影响。不写未执行的过程，不添加 AI 署名。
- 提交信息先作为计划的一部分展示，确认前不提交。

## 4. 展示计划并确认

计划至少包含：

- 当前分支和远端；
- 将暂存的文件列表（含新增文件）；
- 已有暂存区内容的处理方式；
- commit message；
- 实际执行的验证及结果；
- 是否推送，以及首次推送是否设置 upstream；
- 未纳入本次提交的相关改动或风险。

询问用户是否按此计划提交；计划包含推送时，一并确认推送范围。得到明确确认前，不执行任何写 Git 状态的命令；用户修改范围或提交信息后，重新展示计划。

## 5. 执行并汇报

- 确认后按计划逐个暂存：`git add -- <path> ...`。
- 用 `git diff --cached --name-only` 核对暂存列表；与实际计划不一致时停止并询问。
- 执行 `git commit -m "<message>"`，让 hooks 正常执行。
- 需要推送时，已有上游则 `git push`；首次推送才使用 `git push -u origin <branch>`。用户只要求提交时，停在 commit。
- push 失败时报告输出，不自动 force、pull 或 rebase；commit 保留在本地。
- 最后汇报 commit hash、分支、推送结果和已执行的验证，只报告实际结果。
