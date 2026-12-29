---
name: karpathy-guidelines
description: Behavioral guidelines to reduce common LLM coding mistakes, with a catalog of forbidden code patterns and corrected examples. Use when writing, reviewing, or refactoring code to avoid overcomplication, make surgical changes, surface assumptions, and define verifiable success criteria.
license: MIT
---

# Karpathy Guidelines

Behavioral guidelines to reduce common LLM coding mistakes, derived from [Andrej Karpathy's observations](https://x.com/karpathy/status/2015883857489522876) on LLM coding pitfalls.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

## 5. Make Responsibilities Clear

**Name each step. Explain why it matters. Keep state where it belongs.**

- Give each function a short docstring stating its purpose.
- Separate construction from processing. Put each distinct processing step in a named function.
- Comment each non-obvious rule, constraint, or exception where it applies. Explain what would go wrong without it. Skip comments that repeat the code.
- When iterating over objects, use explicit `for` loops instead of multiline or nested comprehensions and generator expressions. Keep simple one-liners.

- Pass required inputs to the constructor. Set derived fields in the step that computes them.
- Declare dataclass defaults with `field`. Use `default_factory` for mutable defaults.
- Keep intermediate values local. Store them on the object only when later steps or repeated calls need them.

Can a new reader tell why each decision matters and when each field is ready to use?

## 6. Forbidden Patterns Catalog

See [forbidden-patterns.md](forbidden-patterns.md) for 20 concrete cases. Each case shows an explicitly forbidden code block, why it is banned, and the corrected version. The catalog maps to sections 1–5 above.

Apply these bans to code you add or change. If you notice a violation outside your task, report it rather than fixing it.
