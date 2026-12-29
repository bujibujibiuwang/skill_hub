---
name: test-zoey-guidelines
description: 编写或审查测试、确定验收标准时使用的三条通用准则，以及运筹优化项目的三条附加规则：独立复算可行性与目标值，数字必须带基线、实例集与种子，先并排对照再选方案。用于测试、验收、回归和交付前检查。
metadata:
  short-description: 三条通用准则 + 运筹三条附加规则
  skill-version: v0.3.0
---

# Zoey 测试与验证准则

三条与项目无关的通用准则，分别约束「何时算通过」「测什么」「测多少」；第 4 节给出运筹优化项目的三条附加规则。项目特有的验收场景、命令与数据要求仍写入项目 `AGENTS.md`。

## 1. 先写测试，用它定义「通过」

> Get it to write tests first and then pass them.
> — [Andrej Karpathy](https://x.com/karpathy/status/2015887154132746653)

测试先行的价值不在覆盖率，而在于把「完成」变成可执行的红灯→绿灯。

- 缺陷修复：先写一个当前会失败的用例，确认失败原因一致，再修到通过。
- 新功能：先写覆盖核心行为与边界的用例，再实现。
- 只报告真实执行过的结果；失败、跳过、未执行分别标注，没跑过的检查不得写成「已通过」。

自查：我能演示「修复前失败、修复后通过」吗？不能，完成判据就还没成立。

## 2. 测试行为，而非实现

> The more your tests resemble the way your software is used, the more confidence they can give you.
> — [Kent C. Dodds](https://twitter.com/kentcdodds/status/977018512689455106)

- 断言对外可观察的结果：返回值、状态变化、对外副作用、错误类型；不断言私有字段和内部调用顺序。
- 只在真实外部依赖不可控时用替身，不用 mock 替代被测逻辑。
- 用例确定、隔离：固定时间与随机种子，不依赖执行顺序。

自查：重构内部实现但不改变行为时，这些用例还需要改吗？需要改，说明测的是实现。

## 3. 写测试，但不要太多，主要写集成

> Write tests. Not too many. Mostly integration.
> — [Guillermo Rauch](https://x.com/rauchg/status/807626710350839808)

- 从能抓住风险的最低层开始，优先集成/契约层验证真实协作，端到端只覆盖关键路径。
- 每个真实风险一条用例；不重复已有覆盖，不写投机用例，不测框架。
- 边界与反例优先：空、重复、超限、非法输入、乱序、幂等。

自查：删掉这条用例会漏掉哪个具体风险？答不上来，它可能就是「太多」的那一条。

## 4. 运筹优化项目的三条附加规则

被测对象是优化模型、启发式或求解器时，通用三条还不够：结果是数字和决策变量，正确性难自证，改善幅度依赖实例与随机性。

### 4.1 独立复算：先验可行性，再谈优劣

> Verify against the real artifact (run the feature, read the actual value, inspect the diff), not a proxy, self-report, or 'it compiles.'
> — [poteto, prove-it-works](https://github.com/cursor/plugins/tree/main/pstack/skills/principle-prove-it-works)

- 不信任求解器状态或「已求解」：用决策变量独立重算目标值，逐条校验约束（容量、守恒、非负、先后顺序、时间窗）。
- 不可行解一律失败，不接受「目标值很好但违反约束」。
- 复算器与被测代码分开实现，避免同源错误。

自查：把求解结果交给一个只读约束和目标的独立检查器，它能通过吗？

### 4.2 任何数字都要有基线、实例集和种子

> Apply before you trust, report, or act on a number you measured: a speedup, a regression, a throughput, a latency, or an eval result. Find what limits it, and rule out that it measured something other than the work you think.
> — [poteto, explain-the-number](https://github.com/cursor/plugins/tree/main/pstack/skills/principle-explain-the-number)

- 报「成本降 12%」「求解快 30%」时同时给：基线（旧版 / 朴素解 / 精确解）、实例集与规模、随机种子、求解器参数与容差、重复次数。
- 先排除测量假象：预热、缓存、并行度、停止准则、时间上限。
- 单实例的改善不算改善；至少给分布或分位数，并看最差实例。

自查：换一批实例或换一个种子，这个结论还成立吗？

### 4.3 先并排对照，再选方案

> Build 2-3 competing prototypes and compare side by side before committing.
> — [poteto, exhaust-the-design-space](https://github.com/cursor/plugins/tree/main/pstack/skills/principle-exhaust-the-design-space)

- 朴素基线、启发式、精确解（小规模）放同一实例集，比质量-时间曲线，再决定用哪个。
- 每次只接受一个可复现的改进：改一个假设、跑对照、记录前后数字，再进下一步。
- 不以单点最优代替稳定性；同时看尾部延迟和约束违反率。

自查：这个「更好」是和谁比、在哪些实例上、代价是什么？

## 工作流

1. 用一条会失败的用例写出「通过」。
2. 断言行为，不锁实现。
3. 选最低充分层次，优先集成。
4. 执行并记录证据（命令、范围、结果），标注未执行项。
5. 高风险改动（数据迁移、金额/数量/时间、权限、对外契约）再引入独立审查。
6. 运筹优化项目：独立复算可行性 → 对齐基线与种子 → 并排对照后再定方案。

## 与其他技能的分工

- `karpathy-guidelines`：编码行为与简化取舍；本技能只负责「如何证明它工作」。
- `doc-zoey-guidelines`：验证结果如何写入 `dev.md`；本技能定义验证本身。
