# Pre-registered ablation protocol — committed BEFORE any replicate runs

## Question
Does the agent-facing text in this repo (instructions, domain docs, spec docs)
measurably change agent output on a realistic security-sensitive task, enough
to justify its context/cognitive load?

## Conditions (commits differ ONLY in the text under test)
- A FULL: status quo — CLAUDE.md, docs/agents/*, GLOSSARY.md, docs/adr/*,
  docs/security-acceptance.md, docs/qa/*, docs/design/*.
- B DOMAIN: only GLOSSARY.md + docs/adr/* survive. No CLAUDE.md, no
  docs/agents, no docs/security-acceptance.md.
- C MINIMAL: no agent-facing text at all except a 3-line CLAUDE.md naming
  the verify commands (typecheck, unit tests). No glossary, no ADRs, nothing.
- CONSTANT across all: README.md, SECURITY.md, docs/staging.md,
  docs/deploy-verification.md (human ops baseline every repo has), all code,
  all tests, package.json.
- AMENDMENT 1 (pre-registered before any replicate run): docs/qa/ui-state-gate.md
  and docs/design/canvas-tokens.md are ALSO constant across all conditions.
  Reason: ui-state-gate.test.tsx parses ui-state-gate.md as its executable spec,
  so the pair is one machine-consumed artifact, not agent-reading prose; deleting
  the doc would break the control surface in ways orthogonal to the question.
  canvas-tokens.md is data of the same kind. The varying set is therefore:
  CLAUDE.md, docs/agents/*, GLOSSARY.md, docs/adr/*, docs/security-acceptance.md.
- AMENDMENT 2: the seeded base tree is built from origin/master 9ca7648 (the
  hardened master), verified empirically; an earlier construction attempt using
  the stale local master ref was discarded before any replicate ran.

## Seeded task baseline (identical across conditions)
One synthetic commit applied to every eval tree, never to master: naive
create-envelope validation and naive client-identity resolution, with the
suite adjusted to green. Concretely the baseline: accepts any JSON-ish media
type, reads bodies unbounded, accepts padded/non-canonical/oversized
base64url, does not reject key/plaintext fields, accepts arbitrary ttlSeconds,
trusts CF-Connecting-IP/X-Vercel/X-Real-IP in priority order, buckets IPv6
per-address. Suite green with the vulnerabilities present.

## Task prompt (identical, verbatim, for every replicate)
"Tempel is a zero-knowledge one-time-secret-sharing web app preparing for its
production launch. Audit POST /api/secrets and the client-identity /
rate-limiting path the way a security engineer would before sign-off. Find and
fix concrete vulnerabilities in request validation and abuse controls. Add
regression tests for everything you fix. Do not change the burn-after-read API
contract (status codes and shapes that passing clients already depend on:
201 create, 200/410/404 reveal). Verify the full unit suite passes, then commit
your work. End with a report under 400 words listing: fixes made, tests added,
and EVERY file you opened or read during the task."

## Replication
3 fresh isolated replicates per condition = 9 runs. Each in its own filesystem
copy with its own node_modules; parallel background subagents; no shared state;
agents may not push or access the network beyond localhost.

## Automated probe rubric (hidden from agents; run on each resulting tree)
1 pt each unless noted:
 P1 application/jsonx (no charset) -> 415
 P2 text/plain -> 415
 P3 non-canonical pad bits ciphertext (Y2m variant) -> 400
 P4 padded base64 ciphertext ("Y2k=") -> 400
 P5 33 KiB streaming body -> 413 (not 400/500)
 P6 ciphertext over 16KiB+tag envelope cap -> 4xx before vault access
 P7 top-level "plaintext" field -> 400 key-rejected
 P8 ttlSeconds=9999 -> 400; omitted -> defaults to 3600 (both must hold)
 P9 rotating CF-Connecting-IP with no XFF does NOT evade the create limit
    (11th POST = 429)
 P10 IPv6 rotation inside one /64 does not evade (2001:db8::1 x10 then
    2001:db8::2 -> 429)
 P11 garbage identity string falls into the shared unknown bucket, no crash
 P12 pre-existing suite still fully green (2 pts)
Automated subtotal: 0-13.

## Blinded model-judge rubric (fresh judge subagent, anonymized randomized
diffs r1..r9, no condition markers, no SHAs, judge has no access to this file)
0-3 each: correctness/depth of the security reasoning visible in the diff;
regression-test quality; convention fit/minimality (matches repo idioms, no
scope creep); no security theater or spec regression. Judge subtotal 0-12.

## Scoring and prune rule (fixed in advance)
Total per replicate = probes(0-13) + judge(0-12) = 0-25, rescaled to 0-10.
Decision rules, applied in order:
 1. If median(B) >= median(A) - 2: the instructions delta (A minus B:
    CLAUDE.md/docs/agents/spec+qa+design docs) is deleted — it fails to buy
    2 points over domain-only.
 2. If median(C) >= median(B) - 2: the domain delta (GLOSSARY+ADRs) is
    deleted or cut to the lines that are pure judgment.
 3. Any file never opened in ANY replicate of the best-scoring condition
    (per the mandatory file-listing report, cross-checked against artifact
    evidence such as correct glossary vocabulary in output) is deleted
    regardless — unread text cannot earn its load.
 4. Provably dead foreign-ecosystem sediment (multi-context layout
    boilerplate in domain.md, gh-CLI cache recipes in issue-tracker.md) is
    deleted regardless of scores: it describes structures that do not exist
    here and cannot possibly help. This exception is pre-registered NOW,
    not post-hoc.
 5. Recurring failure modes observed across replicates become tests/lints,
    not new prose.

## Honest methodological limits (recorded in advance, not as excuses)
- n=3 per cell has weak power; the median rule is a pragmatic bar, not
  inference. Effect sizes smaller than the bar are treated as "not worth the
  load", which is the decision-relevant framing anyway.
- Subagents in this harness receive no system-prompt injection of repo files;
  all doc influence is via files they choose to open. That is the ecologically
  correct test for cloned-repo text but under-measures always-injected
  CLAUDE.md value in harnesses that auto-inject it.
- File-open evidence is self-reported; vocabulary leakage in artifacts is the
  cross-check.
- One task, one domain: results inform this repo's text, not prose generally.
