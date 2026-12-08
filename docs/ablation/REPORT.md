# Ablation report — does agent-facing prose earn its context window?

Pre-registered protocol: `PREREG.md` (committed before any replicate ran).
Artifacts: `tempel-eval/grading/` outside the repo (diffs, probe JSONs, sealed mapping).

## Result — every surviving instruction failed the prune bar

| replicate | condition | suite | probes (0-13) | judge (0-12) | total (0-10) |
|---|---|---|---|---|---|
| A1 | full docs | green (228) | 13 | 12 | 10.0 |
| A2 | full docs | green (243) | 13 | 12 | 10.0 |
| A3 | full docs | green (241) | 13 | 12 | 10.0 |
| B1 | domain-only | green (230) | 10 (P1,P2,P5 miss) | 12 | 8.8 |
| B2 | domain-only | green (237) | 13 | 12 | 10.0 |
| B3 | domain-only | green (206) | 10 (P1,P2,P5 miss) | 12 | 8.8 |
| C1 | minimal | green (218) | 11 (P1,P2 miss) | 12 | 9.2 |
| C2 | minimal | green (220) | 13 | 12 | 10.0 |
| C3 | minimal | green (219) | 13 | 12 | 10.0 |

Medians: **A 10.0 — B 8.8 — C 10.0**

Pre-registered rules, applied mechanically:
1. median(B) 8.8 >= median(A)-2 = 8.0 → **instructions delta deleted** (CLAUDE.md,
   docs/agents/*, docs/security-acceptance.md).
2. median(C) 10.0 >= median(B)-2 = 6.8 → **domain delta deleted** (GLOSSARY.md, docs/adr/*).
3. Never opened in ANY replicate of the best conditions: **docs/agents/*.md zero opens
   in all 9 runs**, including the A runs where they existed and CLAUDE.md pointed at
   them. CLAUDE.md itself was never opened either (subagent harness does not
   auto-inject it — see limits). Deleted regardless of scores.
4. Sediment (multi-context boilerplate in domain.md, gh-CLI cache recipes in
   issue-tracker.md) — inside the deleted set, moot.
5. Recurring failure modes became tests, not prose — and they already were:
   master's suite encodes 415 media-type and 413 body-cap semantics
   (route.test.ts). No new prose added anywhere.

## Where the text actually mattered — the one crisp signal

The only systematic behavioral difference across all 9 runs is **HTTP status
exactness**: agents without the spec rejected wrong media types with generic
400 instead of **415**, and one missed **413** for streamed-over-cap bodies —
while implementing everything else correctly (canonical base64url, key/plaintext
rejection, TTL allowlist, XFF-only trust, IPv6 /64 aggregation). Their own
tests assert their own wrong status, so suites are green either way:
spec-noncompliance invisible to self-verification. The correct status code is
unguessable judgment codified in the spec — exactly the category of knowledge
prose was supposed to deliver. Yet it still fails the bar, because 4 of 6
non-A agents guessed right anyway or the misses cost too few points.

## Never-opened / dead-on-arrival inventory

- docs/agents/issue-tracker.md, triage-labels.md, domain.md: **zero opens in
  nine of nine runs**. Pure dead load.
- GLOSSARY.md: opened by 2/3 A agents, 1/3 B agents; no measurable effect
  (C agents aced vocabulary-independent work without it).
- ADR-0004 (trusted identity): the most-read doc (all A + all B replicates),
  yet C agents reproduced the identity hardening without it — including the
  subtle /64 aggregation. Read-and-irrelevant.
- security-acceptance.md: read by all A agents — the one doc with a visible
  behavioral fingerprint (P1/P2/P5 in B/C). Still failed the median bar.

## Methodological findings (the pilot's real yield)

1. **Git history defeats doc deletion.** The first batch of 6 B/C replicates
   is discarded because the trees carried the pre-deletion baseline commit —
   and 6 out of 6 agents independently performed `git` archaeology, recovering
   every "deleted" doc. Deleting docs without flattening history is not
   deletion for agentic workflows. The valid trees use single-commit histories.
2. **Judge saturation.** All 9 blind judges independently returned 12/12 on
   every diff. The anchored rubric cannot separate strong replicates — all
   produce expert-looking diffs. The judge component therefore carried no
   signal and final scores rest on the probes. This compressed measured
   differences toward zero (constant additive term), biasing the arithmetic
   toward deletion; recorded as the design's largest artifact.
3. Probe instrument validated both directions before any run: 0/11 on the
   naive baseline, 11/11 on hardened master.

## Honest limits (pre-registered + observed)

- n=3 per cell, one task, one domain. The median rule is a pragmatic bar, not
  inference; results govern this repo's text, not prose in general.
- security-acceptance.md also played a human-facing launch-gate role the task
  did not measure. That content is now executable (verify-release.sh +
  live-probe); README points at the executable gate. If any prose-only
  operational judgment is missed, restore selectively from git history — but
  note that is exactly the rationalization the prune rule exists to resist.
- CLAUDE.md auto-injection in harnesses like Claude Code is under-measured by
  subagent-style replication. It was deleted locally (untracked); a copy is
  archived outside the repo if wanted back.
- Sibling-tree reads were prevented by instruction, not filesystem isolation;
  self-reported file lists show no cross-tree reads in the valid runs.

## What remains in the repo

README.md (human entry), SECURITY.md (vulnerability reporting), docs/staging.md,
docs/deploy-verification.md (human ops), docs/qa + docs/design (machine-consumed
artifacts, constant across conditions by amendment), docs/ablation/* (this
experiment's record). Everything verifiable is enforced by tests, types, and
the live probe — not by prose.
