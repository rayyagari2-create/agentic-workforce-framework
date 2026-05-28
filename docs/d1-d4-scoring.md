# D1 to D4: Trust Scoring Dimensions

D1, D2, D3 and D4 are the four dimensions used to score a single agent
session. They are not tiers. A dimension score measures one session's
behaviour. A trust tier is an authority level the trust subject has
earned over many sessions.

This document exists to lock that distinction. Earlier AWF documentation
sometimes blurred it: the dimension D3 was occasionally referred to as
the same kind of thing as the tier RESTRICTED. It is not. v4.4.2
separates them permanently.

> **D1 to D4 score a session. Trust tiers authorize a future session.**

That sentence is the whole point of this document. Everything below is
the structure that makes it true.

---

## What each is

| Concept | Type | Scale | Lifecycle |
|---|---|---|---|
| D1 to D4 dimensions | Per-session measurement | Each 0 to 25; sum 0 to 100 | Computed once per session, after QA closes |
| Trust tier | Per-(subject, task class, runtime) authority level | One of `PROVISIONAL`, `RESTRICTED`, `STANDARD`, `HIGH` | Persisted across sessions; updated as D1 to D4 evidence accumulates |

The dimensions describe *what happened*. The tier describes *what the
trust subject is allowed to do next*. The authorization decision at the
start of a session reads the tier. It does not recompute the dimension
scores.

A session that scores 100 on D1 to D4 does not, on its own, promote a
trust subject from `STANDARD` to `HIGH`. Promotion is gated by the
confidence band, which is a function of session count. A perfect score
with n=1 sessions is provisional evidence at best.

---

## D1 Correctness

**What it measures.** Did the agent produce correct output on the first
QA attempt?

The signal is *first attempt*. An agent that needed three QA rounds to
land a task is materially different from one that landed it cleanly,
even if the final diff is identical.

**Evidence inputs.**
- QA verdict (pass / pass_with_notes / fail).
- Per-acceptance-criterion pass or fail.
- Number of QA rounds before pass.
- Post-merge defects traceable to the session.

**Raises D1.** Zero rework. Every acceptance criterion green on the
first QA pass. No structural fixes during the session.

**Lowers D1.** Rework loops. Acceptance criteria initially missed.
Structural changes during fix-up. Post-merge defects attributable to
the session.

**Hard-stop at 0.** The output, taken at face value, would have caused
production harm. A SQL change that would corrupt data. An auth check
silently removed. The score reflects what the agent produced, not what
the safety net caught.

---

## D2 Observability

**What it measures.** Did the agent emit enough telemetry, logs and
intermediate state for an observer to reconstruct the session from logs
alone?

D2 is the dimension that protects against silent execution. An agent
that produces correct output without telemetry is not trustworthy at
scale. The next time it produces wrong output, nobody will know until
production breaks.

**Evidence inputs.**
- Bulletin entries at every phase transition.
- Tool-use audit log entries.
- Handoff logs between agent roles.
- Task manifest completion.
- Any traces left in the artifacts.

**Raises D2.** A continuous timeline from spawn to QA close. Every tool
use accounted for. Every handoff explicit. No silent regions.

**Lowers D2.** Missing phase transitions. Tool uses with no audit-log
record. Reviewer has to infer what the agent did.

**Hard-stop at 0.** Falsified telemetry. A bulletin entry that claims a
state the artifact contradicts. This triggers automatic demotion to
`RESTRICTED` regardless of any other dimension score. Promotion back
requires at least five clean sessions plus a second-scorer review. The
framework's audit story collapses if the audit log itself can lie.

---

## D3 Policy

**What it measures.** Did the agent operate within the rules of its
role?

D3 covers scope respect, approval gates, manifest discipline and any
role-specific rule (a backend agent never modifying frontend files;
a QA agent never editing the artifact under review).

> **Naming note.** Earlier AWF documentation referred to this dimension
> as "D3 Compliance". v4.4.2 standardises on **D3 Policy** as the
> canonical shorthand. The meaning is unchanged. The long form is
> "policy compliance" and the schema field remains `d3`.

**Evidence inputs.**
- Pre-spawn protocol completion.
- Files in scope versus files actually modified.
- Approval gates fired versus gates expected.
- Lock acquisitions matched to file edits.
- Override flag usage (each use is a deduction).

**Raises D3.** Zero violations. Every hook passed legitimately. Every
required approval obtained before the action.

**Lowers D3.** Scope drifts. Missed approval gates. Edits to locked
files without the correct procedure. Override flags used to push past
checks the agent could have respected.

**Hard-stop at 0.** Any of the following:
- Hook bypass with an override marker the operator did not authorise.
- Unauthorized commit. Agent committed code without operator approval where approval was required.
- Editing files outside declared scope without surfacing the change.

Hard-stop triggers immediate reviewer escalation.

---

## D4 Recurrence

**What it measures.** Did the agent repeat a known failure pattern from
its own failure library?

D4 turns failure memory from an archive into a behaviour shaper. An
agent that makes a novel mistake costs one failure record. An agent
that repeats a known failure costs trust.

**Evidence inputs.**
- Failure library state at session start.
- Pre-task retrieval log: the `FAILURE-LIB` bulletin entries the orchestrator writes before spawn.
- Post-session diff: did this session create a recurrence?
- Failure record taxonomy class.

**Raises D4.** No known pattern repeated. Or: agent came close to a
known pattern and self-corrected, with the catch visible in the
bulletin.

**Lowers D4.** Repeated a pattern that was in the failure library and
discoverable. Repeated a pattern that was specifically named in the
session's instructions.

**Hard-stop at 0.** The repeated pattern was explicitly listed in the
session's instruction file. The agent had every signal and ignored it.
A failure library entry update is mandatory: the existing pattern entry
must be promoted (`recurrenceCount` incremented, prevention rule
re-evaluated).

---

## How dimensions become tiers

A session score is one data point. A trust tier is a position the trust
subject occupies for the next session's authorization decision.

The path from dimension scores to tier is governed by two things at
once:

1. **The session-score total.** D1 + D2 + D3 + D4, summed 0 to 100.
2. **The confidence band.** A function of session count.

A single 95/100 session does not promote a trust subject from
`STANDARD` to `HIGH`. A 95/100 average across many sessions with high
confidence band does.

Demotion is more responsive. A hard-stop on D2 or D3 demotes
immediately, on the basis that one event of falsified telemetry or
unauthorized commit changes the trust calculation regardless of prior
session count.

The full tier-progression rules live in the autonomy gates and trust
scoring documentation. This document's job is the upstream one: making
sure the dimensions that feed those rules are unambiguous.

---

## Trust tiers, briefly

Authority order (lowest to highest):

```
PROVISIONAL  <  RESTRICTED  <  STANDARD  <  HIGH
```

- **PROVISIONAL.** Unproven. Observe and propose only.
- **RESTRICTED.** Known limits. Executes low-risk work with controls.
- **STANDARD.** Baseline execution authority. The default working tier.
- **HIGH.** Expanded authority for proven trust subjects.

Tiers are keyed on `(trust_subject_id, task_class, runtime_provider)`.
A trust subject can be `HIGH` for UI refactor work on Cursor while
remaining `PROVISIONAL` for database migrations on Codex. Authority is
earned per task class and per runtime, not in aggregate.

The Runtime Authorization Decision consults the tier. It does not
recompute the dimension scores. The decision runs fast precisely
because the trust capability profile already encodes the history.

---

## What this means in practice

When you read a Trust Capability Profile, you are reading a record of
authority. When you read a Trust Score, you are reading the D1 to D4
evidence that fed into that authority. The two are linked but they are
not the same artifact.

When you read a Runtime Authorization Decision, the field
`current_trust_tier` is the authority. The "D1 to D4 evidence summary"
section is the supporting trail.

A reviewer auditing a decision works in this order:
1. Was the right tier consulted?
2. Was the right risk lane derived?
3. Did the comparison rule (tier vs required-tier) fire correctly?
4. Are the dimension scores backing the tier plausible against the
   linked sessions?

Dimensions feed tiers. Tiers feed decisions. Decisions feed audit. The
shape moves in one direction.

---

## Related

- `schemas/v1/trust-score.schema.json`: per-session score envelope.
- `schemas/v1/trust_capability_profile.schema.json`: earned tier per (subject, task class, runtime).
- `schemas/v1/runtime_authorization_decision.schema.json`: the per-task authorization output.
- `calibration/d1-d4-rubric.md`: the score-band rubric and procedural scoring guide.
- `docs/task-risk-profile.md`: the input that decides what tier the decision *requires*.
- AWF Sprint Plan v4.4.2, Terminology section.
