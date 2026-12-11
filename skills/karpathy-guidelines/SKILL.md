---
name: karpathy-guidelines
description: Behavioral guidelines to reduce common LLM coding mistakes. Use when writing, reviewing, or refactoring code to avoid overcomplication, make surgical changes, surface assumptions, and define verifiable success criteria.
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

**Make it easy for a new reader to understand what each function does, how important logic works, and when object state is set.**

- Give each function a short docstring that explains its purpose to someone unfamiliar with the repository.
- Add concise comments at important, non-obvious steps and decisions. Explain the reasoning or rule behind the logic where readers need it; don’t merely restate what the code does.
- Separate object creation from distinct data-processing steps. Give each step a named function when it has a clear responsibility of its own.
- Pass required values to the constructor. Populate fields that depend on later processing in the step that produces them.
- Declare actual defaults on the dataclass with `field`. Use `default_factory` for mutable defaults such as lists and dictionaries.
- Retain object attributes for state needed by later steps or repeated use. Keep values used only as intermediate calculations within one function local.
- When building a simple mapping in a loop, prefer explicit `for` iteration and assignment if it makes each step easier for the intended reader to follow. Use a comprehension when it remains clearer; this is a readability choice, not a blanket ban.

Ask yourself: “Can a new reader tell what each function does, why its important steps exist, where each field gets its value, and when it is ready to use?”
