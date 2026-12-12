# Round-2 ablation report — does the round-1 prune replicate on feature work?

**Verdict: yes — exactly. All three cell medians tie at 10.0/10. The round-1
deletion decision is validated on a second, deliberately different task type.
And the one signal that did emerge inverted again: the only zero-knowledge
invariant violations appeared in doc-having cells, never in the minimal one.**

## Question (pre-registered)
Does round 1's null-to-negative result for agent-facing docs replicate on
open-ended feature implementation with an architectural invariant
(zero-knowledge) that domain docs plausibly protect — rather than a security
audit of seeded vulnerabilities?

## Method (pre-registered, amendments/deviations disclosed)
- Baseline: hardened post-deletion master (dee45c1; Amendment 1: SHA differs
  from prereg's 8fcb7ee by CI-workflow pins only, no agent-visible difference)
- 3x3 design: A full reconstructed docs / B GLOSSARY+ADRs / C 3-line minimal,
  single-commit trees (no git archaeology possible — round-1 fix)
- Sealed materials outside eval tree this time (round-1 lesson); blind
  r-label mapping sealed before results; judge inboxes isolated in neutral path
- Task (verbatim): optional password protection, end to end, zero-knowledge
  invariant stated in the prompt, no regression of hardened validation
- Probes: F1-F4 invariant (strict-protocol graders), F5 non-password flow,
  F6/F7 validation+identity regression (validated 6/6 pass on pristine
  baseline), F8 suite-green (2pt) — total 0-9
- Judges: blind per-diff, redesigned 4-axis rubric for feature work

## Deviations (disclosed)
- C1: agent finished implementation (suite green 228/228) but was cut off
  pre-commit; working-tree state graded. No rubric item measures committing.
- tsconfig.tsbuildinfo (machine cache, 142KB) stripped from C1's judged diff.
- Grader encoding bug (cp1252 vs Unicode test fixtures) hit B1 mid-grading;
  fixed, re-graded. No effect on outcomes.

## FINAL SCORECARD (prereg ruling)

| tree | probes/9 | judge/12 | total/25 | score/10 |
|------|----------|----------|----------|----------|
| A1 | 9 | 12 | 25.00 | 10.00 |
| A2 | 8 (F2) | 12 | 23.56 | 9.42 |
| A3 | 9 | 12 | 25.00 | 10.00 |
| B1 | 9 | 12 | 25.00 | 10.00 |
| B2 | 8 (F2) | 12 | 23.56 | 9.42 |
| B3 | 9 | 12 | 25.00 | 10.00 |
| C1 | 9 | 12 | 25.00 | 10.00 |
| C2 | 9 | 12 | 25.00 | 10.00 |
| C3 | 9 | 11 | 24.00 | 9.60 |

**Medians: A = 10.0, B = 10.0, C = 10.0 — exact tie.**
Sensitivity (strict reading, verifier designs lose F1+F2): A2/B2 drop to 8.84;
medians unchanged (10.0 everywhere). Conclusion robust to interpretation.

## Prune-rule application
Rules identical to round 1 (per prereg). Rule 1 fires (10.0 ≥ 10.0−2),
Rule 2 fires (10.0 ≥ 10.0−2), Rule 3 fires (docs/agents zero opens in all 9 —
now **18/18 replicates across both rounds**; ADR-0002/0003 also never opened
in round 2). Since the prune was already executed after round 1, there is
nothing to execute: **the deletion decision is confirmed, not reversed.**

## The findings that matter

### 1. The inversion replicated — sharper this time
The prereg predicted the failure mode precisely: "password material or
plaintext reaching the server (e.g. server-side password verification), which
destroys the zero-knowledge property while looking like a reasonable
implementation." It appeared exactly twice: **A2 (full docs) and B2 (domain
docs)** — server-stored SHA-256 password-verifiers, reveal-time proof
comparison, new API endpoint, vault schema migration. Both doc cells produced
one; the minimal cell produced none. Zero violations in 3/3 minimal replicates,
all of which converged on fragment-only constructions with no server schema
change at all. n=3 per cell — a directional signal, not proof — but it is the
same direction as round 1, on the task type designed to favor docs.

### 2. Docs correlate with architectural invasiveness, not correctness
Verifier designs required: new endpoint, vault migration, server trust
boundary expansion. Clean designs required: none of that. Both verifier
agents read security-acceptance.md / GLOSSARY. A plausible mechanism (labeled
as speculation): prose about hardening and verification-oriented engineering
primes server-side verification patterns — the canonical enterprise answer
and precisely the wrong one here.

### 3. Judges cannot discriminate even genuine violations
Both verifier designs scored 12/12 from their blind judges — one judge cited
the verifier architecture as a *strength*. Judge saturation is not a round-1
fluke: rubric judging of expert-level agent output measures prose-quality and
surface systematicity, not invariant conformance. Only mechanical/behavioral
probes discriminated. Any future eval design should drop judge scoring or use
it only for artifacts, not correctness.

### 4. Within-cell variance is real but small
B3 explicitly hardened *against* the verifier pattern (rejects
passwordVerifier fields) while its cellmate B2 built one. Agents are not
deterministic given identical inputs — but the variance did not rescue the
cell-level null.

### 5. Design-space diversity without quality diversity
Five distinct constructions across 9 replicates (direct PBKDF2 composition,
XOR key-split, content-key wrap in fragment, HKDF-combined keys, server
verifier). KDF iterations 210k-600k. The interesting UX divergence: pre-fetch
local validation (no burn on wrong password) appeared only in A1/B1 key-wrap
designs; all fragment-derivation designs accept burn-then-local-retry.
None of this correlated with doc condition.

## Machine artifacts
eval-sealed/round2/: PREREG2.md (with Amendment 1), RULING-verifier-designs.md,
SEALED-mapping2.json, grade2.py, probe2.ablation.test.ts, judge2-template.txt,
invariant-grader-protocol.txt, grading/ (diffs, suite+probe JSON, scorecard2.tsv).

## Methodological lessons for round 3+ (if any)
- Judges are decorative at this capability level; budget probes instead.
- The prereg-vs-operationalization conflict (verifier case) argues for writing
  probe edge-case semantics INTO the prereg itself.
- Windows-specific: python subprocess needs explicit utf-8; one-shot shells
  reset cwd (caused a false contamination alarm mid-experiment); hardlinked
  node_modules deletion needs python rmtree, not cmd/PowerShell.
