# Deploy verification contract

This contract turns the proxy invariant in [ADR-0001](adr/0001-deploy-target-and-release.md)
into executable launch evidence. It exists because application tests cannot prove
what the public edge does with attacker-controlled client-IP headers.

## Required properties

1. The trusted proxy replaces `X-Forwarded-For` with the verified client address.
2. The trusted proxy discards client-supplied `CF-Connecting-IP`,
   `X-Vercel-Forwarded-For`, and `X-Real-IP` before forwarding.
3. Rotating attacker-controlled forwarding headers cannot reset the POST
   rate-limit budget.
4. The verified client address still receives `429` with `Retry-After` after
   the POST budget is consumed.
5. The Node origin is not publicly reachable outside the trusted proxy path.
6. The probe result is captured as launch evidence.

## Probe command

Run the probe from a machine outside the release host and outside any trusted
network path to the origin. Running it on the release host itself can produce a
false origin-isolation result.

```sh
node scripts/live-probe.mjs "https://<release-host>" --edge \
  --origin "http://<release-host>:3000" \
  --evidence /tmp/tempel-edge-probe.json
```

The staging Compose stack uses container port 3000 but does not publish it. If
`--origin` is omitted, the probe derives `http://<release-host>:3000` for the
staging default. For another origin listener, pass the exact host and port the
public network should not be able to reach.

The boundary check intentionally consumes the probing client address's POST
budget for the current rate-limit window. Wait for that window to reset before
rerunning the probe from the same public address.

## Observable pass criteria

The probe must report all existing edge checks, including HTTPS, File Vault
health, the absent seed route, reveal `200` then `410 burned`, `Cache-Control:
no-store`, malformed and unknown IDs, key rejection, and security headers.

The deploy-boundary checks must also pass:

- `429 real client after cap`: an unspoofed over-budget POST returns `429` and
  `Retry-After`.
- `rotated X-Forwarded-For cannot reset budget`: several over-budget POSTs
  carrying different attacker-controlled `X-Forwarded-For` values all return
  `429` and `Retry-After`.
- `CF-Connecting-IP discarded`, `X-Vercel-Forwarded-For discarded`, and
  `X-Real-IP discarded`: over-budget POSTs carrying those headers all return
  `429` and `Retry-After`.
- `origin not publicly reachable`: the direct-origin health URL does not return
  the Tempel health response. A DNS resolution failure is inconclusive and
  fails the check rather than counting as proof of isolation.

Over-budget POSTs use invalid envelopes. The limiter runs before validation,
so these requests still consume budget but do not write a Secret if a spoofed
header accidentally reaches the app.

## Evidence

With `--evidence`, the probe writes JSON:

```json
{
  "schema": "tempel.live-probe.v1",
  "mode": "edge",
  "target": "https://<release-host>",
  "origin": "http://<release-host>:3000",
  "startedAt": "<utc timestamp>",
  "pass": true,
  "runner": {
    "node": "v22.x.x",
    "platform": "<probe runner platform>"
  },
  "checks": [
    { "name": "429 real client after cap", "pass": true, "detail": "status=429 retry-after=..." }
  ]
}
```

Attach the JSON to the release candidate's launch record. Do not commit real
hostnames, IP addresses, or generated probe IDs to the repository.

## Limits of the proof

A passing probe proves the behavior visible from the probing network at that
time. It does not prove origin isolation from every possible network path, and
it does not replace firewall or host-level review. It does prove that a client
on the public path cannot use the documented forwarding-header spoofing methods
to escape the POST rate limit.
