# ADR-0004 — Trusted client identity and IPv6 aggregation

Date: 2026-12-08. Status: accepted.

## Context

The original limiter accepted several platform-specific client-address headers in priority order. That made correct behavior depend on perfect edge stripping and silently changed meaning if the deployment platform changed. Per-address IPv6 buckets also made rotation through a single customer network trivially inexpensive.

## Decision

Canonical Tempel trusts only the first address in the proxy-owned `X-Forwarded-For` value. `CF-Connecting-IP`, `X-Vercel-Forwarded-For`, and `X-Real-IP` are ignored by the application even if they reach it. Missing, empty, or syntactically invalid identity uses the shared `unknown` bucket. IPv4 clients retain per-address budgets. IPv6 clients are aggregated by their first 64 bits (`/64`). Moving to a different trusted proxy platform requires amending this decision rather than adding silent fallback order.

## Consequences

A correctly configured edge must still replace `X-Forwarded-For` and strip the other platform headers. Shared NATs and shared IPv6 networks can false-positive more often, while attackers lose simple per-address rotation. The in-process limiter remains a small abuse control, not a global DDoS defense.
