# Agent-facing text audit — 2026-12-08 (pre-registered)

Scope: all unstructured text an agent working in this repo may consume.
Out of scope (deleted from audit population): untracked pi-session artifacts
(MISSION.md, NOTES.md, RESOURCES.md, learning-records/, lessons/, reference/)
— personal session state, not repo canon, never propagated to clones.

## Inventory and classification

Classification per claim: R = restates code/types (delete), M = mechanically
enforceable (convert then delete), J = irreducible judgment (keep if concise),
O = operational human runbook (not agent instruction; out of experiment).

### CLAUDE.md — 367 B, UNTRACKED+gitignored
- Finding 0: the root instruction file does not propagate to fresh clones. Any
  measured effect of "root instructions" is local-only. This is itself a defect:
  either track it or accept it does nothing for other agents.
- 3 lines of pure pointers to docs/agents/*. Pointer wording is weak
  ("See docs/agents/x.md" with no trigger branches). Class: M for the pointer
  question itself — resolved by the ablation, not by conversion.

### docs/agents/domain.md — 2,141 B
- "Read GLOSSARY.md and ADRs before exploring" — behavioral prior. J-ish, but
  testable in ablation.
- GLOSSARY-MAP / multi-context layout — R: repo is single-context; ~40% of the
  file describes a structure that does not exist here. Dead prose.
- "proceed silently if absent" — no-op (default behavior). DELETE candidate.
- "use the glossary's vocabulary / flag ADR conflicts" — genuine judgment
  guidance, cannot be linted. Keep candidate, one line each.

### docs/agents/issue-tracker.md — 4,163 B
- ~70% is `gh` CLI usage recipes — CACHE of `gh --help` and model pretraining.
  Classic restatement of the environment. DELETE candidate.
- Wayfinder section (map/child/blocking/frontier/claim/resolve) — instructions
  for a workflow skill that no task in this repo's history has used. Sediment.
- "PRs as request surface: no" — one factual line, repo-specific. Keep as one line.

### docs/agents/triage-labels.md — 1,072 B
- 5-label mapping table, plus a leftover column referencing mattpocock/skills
  (foreign ecosystem). Repo-specific fact, small. M: existence of labels in the
  tracker is checkable with `gh label list` — convert to a script; the mapping
  prose itself is only needed when triaging. Disclosure candidate, not deletion.

### GLOSSARY.md — 3,124 B
- State machine table (Created/Viewable/Burned/Expired + legal order) — R/M:
  vault-persistent tests already pin transitions atomically. The *vocabulary*
  (one-word anchors: Burn, Reveal, Envelope, Fragment Key) is a leading-word
  asset — irreducible as prose because its function is naming.
- Zero-Knowledge qualification (claims apply to unmodified deployed app) — J:
  subtle, not in any test. Keep.
- Tombstone-vs-purge distinction — J: subtle lifecycle semantics, partially in
  tests but the *reasoning* is not. Keep, concise.

### docs/adr/0001..0004 — 6,033 B total
- Decision lines mostly R/M now: ADR-0004 behavior is fully pinned in
  rate-limit.test.ts; ADR-0003 hardening is in compose.staging.yaml; ADR-0001
  release order is ci.yml + verify-release.sh.
- Context/Consequences sections — J: rationale is the irreducible part
  (why no backups, why /64, why amend-not-extend). This is what ADRs are for.
- Conversion target: nothing left unconverted except what is already enforced.

### docs/security-acceptance.md — 13,083 B (largest doc)
- Threat table rows restate test behavior row-by-row, including file paths of
  the test seams — M/R: it is a hand-written index of the test suite. The
  observable-behavior contract column is the actual spec. This is THE candidate
  text whose empirical value the ablation measures (it spells out exact status
  codes an implementer must hit).
- Launch gate checklist — O: human release ops.

### docs/qa/ui-state-gate.md — 3,521 B
- Already machine-enforced: ui-state-gate.test.tsx parses this file and renders
  every named state. Inverting it to pure code is possible but the doc IS the
  spec the test consumes — a rare case of prose-as-executable-artifact. Keep as
  is; it is not context-load prose (agents do not read it unless doing UI work).

### README.md — 4,748 B — O mostly; held CONSTANT in the ablation as the
ecological baseline every repo has. Abuse-limits section restates rate-limit.ts
but is human-facing onboarding, not agent instruction.

### docs/staging.md, deploy-verification.md — O: human ops runbooks, out of
the experiment, no agent-instruction role.

## Conversion actions taken before the ablation
1. None needed. Audit finding: the hardening branch already converted nearly
   every enforceable claim into tests, CI, or the release probe. The one
   residual candidate (checking the five triage labels exist in the tracker)
   is not worth enforcement: the lookup is one cheap `gh label list` away,
   so prose about it is a cache that fails the writing-for-agents test, not a
   missing lint. Documented here as a conscious negative decision.
2. Deletions of dead prose happen ONLY per the pre-registered prune rule after
   measurement, except provably dead foreign-ecosystem sediment (multi-context
   layout boilerplate, gh-cli cache recipes) — see PREREG.md for exactly which.
