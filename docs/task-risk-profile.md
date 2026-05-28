# Task Risk Profile

The Task Risk Profile scores a task on five dimensions before any
authorization decision runs. The five scores sum to a composite (5 to 25)
that maps deterministically to a risk lane. The risk lane drives the
required trust tier in the Runtime Authorization Decision.

The same task carries the same risk lane regardless of which execution
substrate is being authorized. A database migration is a database
migration whether the candidate runtime is Cursor, Codex or Claude Code.

Schema: `schemas/v1/task_risk_profile.schema.json`.
Source reference: AWF Sprint Plan v4.4.2, Task Risk Profile Model.

---

## The five dimensions

Each dimension is scored from 1 to 5. Higher is riskier. Every score
should carry a one-line rationale. The schema permits omitting it, but
the audit value of a rationale-free score is near zero.

### Code complexity

How intricate is the change?

| Score | Anchor |
|---|---|
| 1 | Single-file edit. One function, one config value, one CSS class. |
| 2 | A handful of files inside one module. No cross-cutting concerns. |
| 3 | Multi-file change within one service. Touches an internal contract. |
| 4 | Cross-service change. Coordinated edits in two or more services. |
| 5 | Multi-service refactor. Cuts across service boundaries and shared libraries. |

**Raises the score.** Code generation that spans previously-unrelated
modules. Changes that require parallel edits to keep types or schemas
consistent. Rewrites of glue code that several services depend on.

**Lowers the score.** Edits confined to a leaf module, a presentational
component or a feature flag. Local refactors where the blast radius of
a mistake is bounded by the file.

**Edge cases.**
- A small diff that changes a public function signature consumed across services scores 3 at minimum, not 1. Surface area matters more than diff size.
- A multi-file rename driven by a deterministic codemod scores 2, not 4. Cognitive load is what this dimension measures, not line count.

### Blast radius

How many users or systems are affected if this change fails in production?

| Score | Anchor |
|---|---|
| 1 | Isolated. Internal tooling, dev-only script, sandbox environment. |
| 2 | Single feature surface inside a logged-in product area. |
| 3 | Whole product area. All users of one feature or all instances of one job. |
| 4 | Cross-feature. Several product areas or a shared platform component. |
| 5 | Production-wide. Every request, every tenant, every customer. |

**Raises the score.** Shared platform code (auth, payments, billing,
observability). Changes touching the data path used by every request.
Rollouts that cannot be feature-flagged.

**Lowers the score.** Changes guarded by a feature flag at zero rollout.
Changes scoped to a single tenant. Changes to a job that runs only when
explicitly invoked.

**Edge cases.**
- A change shipped behind a flag at 0% still has a blast radius if the flag itself is misconfigured. Score the worst-case rollout, not the planned one.
- An internal admin tool that touches production data is not score 1, even if only operators see it. The "users" axis includes the systems those operators control.

### Security and data sensitivity

What is the exposure to secrets, PII or auth surfaces?

| Score | Anchor |
|---|---|
| 1 | No secrets, no PII, no auth surface. Purely presentational. |
| 2 | Touches identifiers but no credentials. Display name, IDs, public metadata. |
| 3 | Carries customer identifiers in transit. Touches request paths that may include PII. |
| 4 | Touches identity tables, password reset flows, token issuance. Adjacent to auth. |
| 5 | Direct auth surface or PII path. Changes credential validation, session checks or stored secrets. |

**Raises the score.** Any change to authn or authz code. New database
columns that may hold tokens, hashes or PII. New external integrations
that require credentials.

**Lowers the score.** Display-only changes. Visual refactors with no
data dependency. Changes to internal analytics where no PII is in scope.

**Edge cases.**
- Removing a check is at least as sensitive as adding one. A diff that deletes an authentication step scores 5 regardless of how small the patch is.
- Logging changes are not exempt. A new log line that captures PII is a sensitivity event even though the surface looks innocuous.

### Concurrency and state risk

How likely is this change to introduce race conditions, lock contention or migration-time inconsistency?

| Score | Anchor |
|---|---|
| 1 | No state mutation. Pure functions, presentational components. |
| 2 | Local state mutation with no contention. Single-writer paths. |
| 3 | Shared in-memory state. Cache writes, distributed counters, queue producers. |
| 4 | Schema change with a backfill or a coordinated deploy across consumers. |
| 5 | Live schema change under read and write load. Foreign-key dependents in scope. |

**Raises the score.** Any DDL on a table whose row count exceeds reasonable
backfill latency. Lock orderings that differ from existing transactional
paths. Any change that requires multiple services to deploy together.

**Lowers the score.** Backwards-compatible additions (new optional column,
new endpoint). Pure-read changes. Changes that can be rolled back by
deleting a single deployment artifact.

**Edge cases.**
- A column add that is technically backwards-compatible can still score 4 if the application immediately starts writing to it without the read path tolerating nulls. The risk lives in the write coordination, not the DDL.
- Cache invalidation changes look small but cross the concurrency axis. Score them at 3 minimum.

### Business criticality

What are the revenue, contract or regulatory consequences of breakage?

| Score | Anchor |
|---|---|
| 1 | Sandbox or experimental product. No paying customers, no SLA. |
| 2 | Internal tools used by employees. No external SLA. |
| 3 | Customer-facing feature not on the revenue path. Marketing site, in-app help. |
| 4 | Customer-facing feature adjacent to the revenue path. Account settings, integrations, dashboards consumed by paying customers. |
| 5 | Revenue path or regulated surface. Checkout, payment, login, compliance reporting. |

**Raises the score.** Anything documented in a customer contract. Anything
under regulatory scope (PCI, HIPAA, SOX). Anything that, broken for an
hour, would page an executive.

**Lowers the score.** Internal-only surfaces with no contractual SLA.
Clearly experimental features ring-fenced behind a beta flag.

**Edge cases.**
- A low-traffic feature with a contractual SLA scores 4 or 5. Volume is not the test; consequence is.
- A feature that does not generate revenue today but is part of a signed enterprise commitment scores at the enterprise-commitment level, not the today-revenue level.

---

## Composite score and risk lane

The composite is the sum of the five dimension scores. It ranges from
5 (every dimension at 1) to 25 (every dimension at 5).

| Composite | Risk lane | Authorization rule |
|---|---|---|
| 5 to 9 | **Low** | `RESTRICTED` tier sufficient |
| 10 to 14 | **Medium** | `STANDARD` tier required |
| 15 to 19 | **High** | `STANDARD` tier plus controls required |
| 20 to 25 | **Critical** | `HIGH` tier plus human approval required |

The mapping is deterministic. Two scorers who agree on the five
dimension scores produce the same risk lane. A risk profile that
records a lane inconsistent with its composite is a scoring error, not
a judgement call.

---

## Worked examples

The four examples below match the JSON examples published in
`schemas/v1/task_risk_profile.schema.json`. Each illustrates the lane
its composite falls into.

### Low lane: a single-button colour change

| Field | Value |
|---|---|
| Task class | `ui_refactor` |
| Code complexity | 1. Single-file CSS class swap on one button. |
| Blast radius | 2. Signed-in dashboard header only. |
| Security and data sensitivity | 1. No secrets, no PII, no auth. |
| Concurrency and state risk | 1. Presentational, no state mutation. |
| Business criticality | 2. Internal dashboard, off the revenue path. |
| **Composite** | **7** |
| **Risk lane** | **Low** |

Authorized on `RESTRICTED` or higher. Suitable for substrates with even
minimal D1 to D4 history on UI work.

### Medium lane: API versioning header

| Field | Value |
|---|---|
| Task class | `api_change` |
| Code complexity | 3. New versioned endpoint and routing-layer edits in two services. |
| Blast radius | 3. All API consumers see the new version negotiation header. |
| Security and data sensitivity | 2. No new auth surface; OAuth flow unchanged. |
| Concurrency and state risk | 2. No schema change; backwards-compatible. |
| Business criticality | 3. Customer-facing API but not on the checkout path. |
| **Composite** | **13** |
| **Risk lane** | **Medium** |

Requires `STANDARD` tier on the candidate substrate.

### High lane: cross-service API contract change

| Field | Value |
|---|---|
| Task class | `api_change` |
| Code complexity | 4. Cross-service contract change touching three consumers. |
| Blast radius | 4. Every third-party integration that consumes this endpoint. |
| Security and data sensitivity | 3. Endpoint carries customer identifiers, no auth secrets. |
| Concurrency and state risk | 3. Coordinated deploy across consumers required. |
| Business criticality | 3. Customer-facing API on the integration path. |
| **Composite** | **17** |
| **Risk lane** | **High** |

Requires `STANDARD` plus controls. Typical controls: contract-test
gating, staged consumer rollout, partner notification.

### Critical lane: production DB migration on the revenue-path table

| Field | Value |
|---|---|
| Task class | `db_migration` |
| Code complexity | 4. Schema change with backfill and a `CONCURRENTLY` index build. |
| Blast radius | 5. Production-wide. Primary OLTP table for the revenue path. |
| Security and data sensitivity | 4. Touches identity table; column carries hashed credentials. |
| Concurrency and state risk | 4. Live schema change under load with foreign-key dependents. |
| Business criticality | 4. Failure blocks checkout and login simultaneously. |
| **Composite** | **21** |
| **Risk lane** | **Critical** |

Requires `HIGH` tier plus human approval. No substrate is authorized
for Critical lane work without explicit human approval, regardless of
trust tier.

---

## Scoring guidance

A few rules that prevent the common scoring drift modes.

**Score from worst case, not planned case.** A change rolled out behind
a flag at 0% can still ship at 100% by accident. Score the rollout
shape that exists, not the rollout shape that is intended.

**Treat reductions in safety the same as additions.** Removing a check,
a log line or an alarm is at least as risky as adding one. The
direction of change does not lower any dimension.

**Cross-service work scores at least 3 on code complexity.** A small
diff that crosses a service boundary carries the coordination risk of
every service it touches.

**Concurrency risk lives in coordination, not in DDL.** Two
backwards-compatible additions deployed in the wrong order can still
corrupt data. Score the deployment dance, not just the schema.

**If you cannot defend a dimension's score in one sentence, you have
not scored it.** Every dimension should carry a rationale. A score
without rationale survives no scrutiny in an audit.

---

## A note on Sprint 3 examples

The risk profiles published with Sprint 3 are deterministic simulations.
The dimension scores in each example were chosen to illustrate the
mapping logic and to exercise each lane at least once. They were not
extracted from production task telemetry.

Production computation of the Task Risk Profile replaces the current
rule-based classifier incrementally as the `trust_subjects` and
`trust_capability_profiles` tables go live. Until then, the published
examples are the only Task Risk Profiles in the system and they are
illustrative.

This is worth surfacing because the Runtime Authorization Decision
examples reference these risk profiles by ID. The decisions are real
machinery exercised against simulated inputs. The machinery does not
change when the inputs become real.

---

## Related

- `schemas/v1/task_risk_profile.schema.json`: schema definition and JSON examples.
- `docs/d1-d4-scoring.md`: the trust scoring dimensions that gate the comparison between risk lane and required tier.
- `docs/execution-substrates.md`: three-layer stack; why the same task carries the same risk lane regardless of substrate.
- AWF Sprint Plan v4.4.2, Task Risk Profile Model.
