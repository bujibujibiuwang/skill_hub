---
name: algorithm-explanation
description: Create clear, traceable algorithm explanation documents from requirements, code, formulas, data definitions, or model outputs. Use when explaining an algorithm to business, product, operations, engineering, or mixed audiences; do not use for generic code documentation without decision logic.
---

# Algorithm Explanation

Turn implementation or model logic into an explanation that a reader can validate and use. Preserve the algorithm's actual behavior; do not invent business rules, optimality claims, causal claims, or missing exception handling.

## Working method

1. **Define the decision.** State what decision the algorithm makes, for whom, at what cadence, granularity, horizon, and with which success measures. Separate supplied facts from working assumptions.
2. **Build the input contract.** List each input, unit, grain, time range, source, required/optional status, and the business meaning of missing or invalid data.
3. **Normalize the logic.** Convert code and formulas into business-observable rules. Make precedence explicit: hard constraints, primary objectives, secondary preferences, tie-breakers, and fallback/manual review.
4. **Make time and state visible.** Show trigger time, decision horizon, lead time, arrival/effect time, inventory/state updates, and re-planning behavior. Do not collapse different dates into one vague “future”.
5. **Decompose the algorithm.** Explain preprocessing, object/entity splits, model or heuristic stages, post-processing, and validation as separate stages. If several subproblems reuse the same objective but have different state balances, say so.
6. **Explain the result.** Define output fields, units, grain, reason codes, KPI formulas, and how a result becomes an operational action. Keep an unfulfilled remainder, blocked branch, or manual-review path visible.
7. **State boundaries.** Label exclusions, unresolved questions, data dependencies, parameter/configuration sources, and cases that require human confirmation.
8. **Trace important claims.** Attach a source section, formula, code reference, or input rule to every non-obvious statement. Use examples as examples, not universal rules.

## Default document structure

Unless the user specifies another format, produce:

1. One-sentence business takeaway.
2. Audience, scope, trigger, cadence, horizon, and decision grain.
3. Inputs and data contract.
4. End-to-end workflow or swimlane.
5. Core rules and formulas, with hard constraints distinguished from objectives.
6. Objective priority or trade-off explanation.
7. Worked example or bad-case explanation when it makes a branch concrete.
8. Outputs, post-processing, validation, and operational handoff.
9. Assumptions, exclusions, open questions, and failure/manual-review paths.
10. Glossary and source traceability.

For visual output, choose the diagram based on the reader's question: process flow for sequence, decision tree for eligibility, timeline for delayed effects, allocation waterfall for quantity distribution, network diagram for route/entity relationships, and priority stack or trade-off matrix for competing objectives. Keep the editable source beside a rendered artifact when practical.

## Non-negotiable explanation rules

- Show “must satisfy”, “preferred”, “observed result”, and “unknown” as different concepts.
- A configured priority or penalty is not automatically a business objective, and feature contribution is not proof of causation.
- “Feasible” means executable under the stated prerequisites; “optimal” requires a scoped, supported claim.
- Every decision branch needs a condition and a default, exception, or review path when applicable.
- Preserve units, denominator, scope, and period for every KPI, quantity, rate, and time value.
- Do not hide MOQ, capacity, minimums, caps, lead time, integer/pack rules, inventory conservation, or fallback behavior in prose.
- If evidence is missing, write “待确认/assumption” and identify exactly what would change the explanation.

## References

- Read [references/document-template.md](references/document-template.md) when drafting a full algorithm explanation document or turning implementation notes into a reviewable spec.
- Read [references/visual-selection.md](references/visual-selection.md) when the deliverable includes diagrams or a one-page explainer.
- Read [references/example-expiry-allocation.md](references/example-expiry-allocation.md) only for inventory, batch, expiry-sensitive allocation, or 允发允收-like distribution scenarios; this is a domain-specific example, not a general rule.
