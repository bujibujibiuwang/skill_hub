# Algorithm explanation document template

## 1. Decision statement

```text
Business decision:
Decision owner / audience:
Trigger and cadence:
Decision grain:
Decision horizon:
Expected KPI and evaluation scope:
```

## 2. Input contract

Use a table with: input name, business meaning, source, grain, unit, effective date, required/optional, validation, and missing-data behavior.

## 3. Logic layers

Describe the layers in this order when they exist:

1. Eligibility/configuration gate.
2. Data cleaning and business-meaning normalization.
3. Time-axis and state initialization.
4. Entity/object decomposition or candidate generation.
5. Hard constraints and conservation rules.
6. Objective hierarchy or heuristic priority.
7. State transition, arrival/lead-time mapping, and post-processing.
8. Output validation and operational handoff.

For each layer, state: input, transformation, decision rule, output, and failure path.

## 4. Priority language

Use a table like this instead of a vague “weighted optimization” paragraph:

| Level | Type | Plain-language rule | Mathematical/technical form | Can be violated? |
|---|---|---|---|---|
| P0 | Hard constraint | Must remain feasible | equation / gate | No, unless explicit relaxation |
| P1 | Primary objective | Protect the most important requirement | objective / lexicographic stage | Only by stated fallback |
| P2 | Secondary objective | Improve after P1 is fixed | objective / tie-breaker | Yes, if it protects P1 |
| P3 | Preference | Improve when capacity permits | penalty / sort key | Yes |

## 5. Output and validation

Define every important output with name, grain, unit, meaning, downstream action, and reason code. Include checks for conservation, non-negativity, timing/lead-time, capacity, integer/pack rules, and consistency between summary KPIs and detail rows.

## 6. Boundaries

Separate confirmed behavior from open questions. Typical boundary labels include: unsupported business rule, missing source field, manual override, data quality block, infeasible case, re-run policy, audit requirement, and parameter ownership.
