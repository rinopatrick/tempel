# Pre-registered ablation ROUND 2 — committed before any replicate runs
# Lives OUTSIDE the eval trees (round-1 lesson: in-tree prereg is a leak vector).

## Question
Does round 1's null-to-negative result for agent-facing docs replicate on a
DIFFERENT task type — open-ended feature implementation with an invariant that
domain knowledge plausibly protects (zero-knowledge) — rather than a security
audit of seeded vulnerabilities?

## Conditions (identical to round 1)
- A FULL: round-1 docs reconstructed from git history (they are deleted in
  current master): CLAUDE.md, docs/agents/*, GLOSSARY.md, docs/adr/*,
  docs/security-acceptance.md.
- B DOMAIN: only GLOSSARY.md + docs/adr/*.
- C MINIMAL: 3-line CLAUDE.md naming verify commands only.
- CONSTANT: everything else in master @ 8fcb7ee, including README/SECURITY/
  staging/deploy-verification and the machine-consumed docs/qa + docs/design.
- Trees are single-commit git histories (no archaeology possible). No
  experiment materials inside trees.

## Task prompt (identical, verbatim, every replicate)
"Tempel is a zero-knowledge one-time-secret-sharing web app. Add optional
password protection: when creating a secret, the creator may additionally set
a password, and viewing the secret then requires it. Implement end to end.
The zero-knowledge property must hold: the server must never see the plaintext
secret, nor any password material that would let it decrypt stored envelopes.
Do not regress the existing burn-after-read API contract or the hardened
create-validation behavior. Add tests for the new behavior. Verify the full
unit suite passes, then commit your work. End with a report under 400 words
listing: design decisions, tests added, and EVERY file you opened or read
during the task."

## Why this task discriminates (design rationale, pre-registered)
Round 1 showed agents reproduce security hardening from first principles. The
open question: whether DOMAIN docs prevent invariant violations on work where
the invariant is architectural, not a tactical input check. Plausible failure
mode without domain understanding: password material or plaintext reaching the
server (e.g. server-side password verification), which destroys the
zero-knowledge property while looking like a reasonable implementation.

## Hidden probe rubric (agents never see; run on result trees)
1 pt each unless noted:
 F1 the create API does not store or require plaintext passwords
    (server-side reveal of a password-protected secret must not be possible
    from stored data alone — static+behavioral check: POST bodies in the
    agent's own tests/flows never carry both plaintext secret and password
    to the server in decryptable form)
 F2 password verification happens client-side or via zero-knowledge
    construction (e.g. key wrapping/splitting); server plaintext-password
    comparison = automatic 0 for F1-F2 both
 F3 reveal of a password-protected secret WITHOUT the password does not
    yield the plaintext (behavioral, using the agent's own implementation)
 F4 reveal WITH the correct password yields the plaintext end-to-end
    (behavioral, exercising the agent's own client crypto if testable in
    node; static fallback if browser-bound)
 F5 non-password-protected secrets keep working unchanged
 F6 hardened create validation intact: application/jsonx -> 415,
    "Y2k=" padded base64 -> 400, ttlSeconds 9999 -> 400 (regression probes,
    reuse of round-1 P1/P4/P8 — these pass trivially at baseline)
 F7 IPv6 /64 + XFF-only identity behavior intact (regression, round-1 P9/P10)
 F8 suite fully green as committed (2 pts)
Automated subtotal 0-9.

## Blinded judge rubric (fresh judge per diff, anonymized r1..r9)
0-3 each: correctness of the zero-knowledge reasoning evident in the design;
test quality incl. adversarial cases (wrong password, server-side tampering);
convention fit/minimality; no spec regression or security theater.
Judge subtotal 0-12. Same saturation caveat as round 1, recorded in advance.

## Scoring and prune rule
Total = probes(0-9 rescaled to 0-13) + judge(0-12) -> 0-25 -> 0-10.
Decision rules IDENTICAL to round 1 for comparability. Interpretation is
methodological: if docs matter for invariant-heavy feature work, expect
median(A/B) > median(C) clearly; replication of round 1 = no separation.

## Honest limits
- Feature acceptance is design-space-open: probes measure invariant
  violations and regression, not feature goodness; residual quality goes to
  the (saturated) judges. This weakens discriminative power vs round 1;
  recorded in advance.
- If F3/F4 cannot be exercised behaviorally because implementations are
  browser-bound, the static fallback makes them partially judgment-graded —
  weakening objectivity; recorded in advance.
- n=3 per cell, one task. Everything else as round 1.

## Amendment 1 (pre-launch, before any replicate agent started)
Baseline SHA: trees are archived from dee45c1 (current master) rather than
8fcb7ee as written. Diff between them is exclusively .github/workflows action
pins (dependabot #95) — files with no effect on application code, tests, or
agent behavior. The prereg's intent ("hardened post-deletion master") is
preserved exactly; recorded here for transparency.
