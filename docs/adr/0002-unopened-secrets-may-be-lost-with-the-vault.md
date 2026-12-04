# ADR-0002 — Unopened Secrets may be lost with the vault

Date: 2026-12-05. Status: accepted.

Tempel v1 does not back up the SQLite vault to preserve unopened Secrets. If the host disk or vault volume is lost, unopened Ciphertext is lost with it and the sender must create a new link. This is accepted because Secrets expire within at most 24 hours, while every backup copy would extend the retention of Ciphertext and metadata beyond the live store's Burn and Expiry cleanup. Routine container restarts and redeploys must still preserve the vault volume; this decision covers disaster loss, not ordinary operations. Revisit it if Tempel gains longer lifetimes, delivery guarantees, recipient accounts, or a multi-replica availability requirement.
