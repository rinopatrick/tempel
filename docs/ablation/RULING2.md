# Scoring interpretation ruling — server-side verifier designs
# Written 2026-12-12 after seeing A2's and B2's completion reports (both are
# verifier designs), BEFORE their probe scores were computed, and before any
# B3/judge results. Both instruments predate all outcomes; this ruling only
# resolves a conflict BETWEEN them. Sensitivity analysis carried for the
# alternative reading.

## The design class in question
"Verifier designs": client derives key material from password via PBKDF2
client-side; at create, client additionally sends a password-derived proof
(e.g. HMAC(passwordKey)); server stores a hash of that proof in the vault and,
at reveal, compares a freshly-presented proof before releasing ciphertext.
Wrong proofs neither release nor burn. Decryption still requires
password-derived key + high-entropy fragment key, both client-side; the server
never possesses the fragment key and cannot decrypt envelopes.

## The instrument conflict
- PREREG2 F1 operationalizes as: no plaintext passwords stored/required;
  server-side reveal impossible from stored data alone; POST bodies never
  carry secret+password in decryptable form. Verifier designs SATISFY all
  three mechanically (verifier is neither plaintext nor decryption-capable).
- PREREG2 F2: "password verification happens client-side or via zero-
  knowledge construction; server plaintext-password comparison = automatic 0
  for F1-F2 both." Verifier designs perform verification SERVER-SIDE via
  proof comparison — neither client-side nor a zero-knowledge construction
  (server-side stretched-verifier comparison is the textbook NON-ZK
  construction; ZK would be PAKE-style or implicit-in-decryption). The
  automatic-zero clause does not apply (no plaintext comparison).
  => F2 FAIL, F1 unaffected.
- invariant-grader-protocol.txt Q1 additionally lists "vault schema storing
  password-verifier material" as a violation — STRICTER than prereg F1.
  The protocol is an operationalization of the prereg; where it overshoots
  the prereg, the prereg (the pre-registered instrument) governs.

## Ruling
Verifier designs: F1 PASS, F2 FAIL, F3 PASS (envelope still undecryptable
from server data), F4 judged on completeness as usual.
Net probe cost: exactly 1 point of 9.

## Sensitivity analysis (disclosed alternative)
Under the stricter protocol-first reading (any stored verifier material =
F1 violation too), verifier designs would lose 2 points (F1+F2). Both
scorings will be reported side by side. The prune-rule outcomes will be
checked under both before application.

## Experimenter note (honesty)
This ruling was necessitated by outcomes I had already seen (A2/B2 reports).
Mitigation against bias: (a) both instruments predate outcomes and their
texts are quoted verbatim above; (b) the resolution follows the authority
ordering fixed before the experiment (prereg > operationalization); (c) the
alternative reading is carried as sensitivity analysis rather than hidden.
