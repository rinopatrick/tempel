# Tempel staging

Use a Linux host with Docker and Docker Compose v2. Point the staging hostname's
DNS directly to that host and allow inbound TCP 80 and 443 to Caddy for TLS.
Use a bare hostname for `TEMPEL_STAGING_DOMAIN`. This setup expects Caddy to be
the first proxy that receives the client connection.

## Required inputs

Before the first run, the operator needs:

- A Linux host with Docker and Docker Compose v2, with inbound TCP 80 and 443
  open to Caddy.
- A bare staging hostname whose DNS A or AAAA record points directly at that
  host. Do not put another proxy in front of Caddy for this verification path.
- A separate probing machine outside the host and outside any trusted network
  path to the origin, with Node.js 22.13 or newer and a checkout of the release
  candidate.
- A launch record outside the repository for the candidate and previous commit
  SHAs, timestamps, probe evidence JSON, and burned-row proof. Do not commit
  real hostnames, IP addresses, or generated probe IDs to the repository.

The Compose stack itself requires no GitHub variables or secrets.

For local staging development only, build the image on the host:

```sh
export TEMPEL_STAGING_DOMAIN=staging.example.com
docker compose -f compose.staging.yaml up --build --wait
```

For a release candidate, deploy the exact immutable CI image instead:

```sh
export TEMPEL_STAGING_DOMAIN=staging.example.com
export TEMPEL_IMAGE=ghcr.io/rinopatrick/tempel@sha256:<ci-recorded-digest>
docker compose -f compose.staging.yaml up --wait
node scripts/live-probe.mjs "https://$TEMPEL_STAGING_DOMAIN" --edge \
  --origin "http://$TEMPEL_STAGING_DOMAIN:3000" \
  --evidence /tmp/tempel-edge-probe.json
```

The immutable deployment pulls the already-built image. A local build fetches
npm dependencies, including the locked self-hosted font packages. Compose
starts one Node 22 app and gives it a persistent SQLite volume. Only Caddy
publishes host ports. It replaces `X-Forwarded-For` with the client address,
strips the other client-IP headers listed in [ADR-0001](adr/0001-deploy-target-and-release.md),
and forwards Reveal responses without caching them. The example uses Caddy's
[automatic HTTPS](https://caddyserver.com/docs/automatic-https).

The edge probe uses a disposable envelope. It requires HTTPS, a healthy File
Vault, and the absence of the removed seed route. Run it from outside the staging host so the
forwarding-header and direct-origin checks exercise the public network path.
The required evidence properties are defined in the
[deploy verification contract](deploy-verification.md). Copy the ID from
`PASS POST 201` to check its Burn in the staging database.

If no separate probing machine is available, use the manual `Edge probe` GitHub
Actions workflow. It runs on a GitHub-hosted runner outside the staging host
with Node.js 22.13, takes the HTTPS target and expected-unreachable origin as
inputs, and uploads the probe JSON as a short-lived artifact. Download that
artifact into the external launch record; do not commit the evidence or real
hostnames to the repository.

```sh
probe_id='<id from PASS POST 201>'
docker compose -f compose.staging.yaml exec -T app node --input-type=module - "$probe_id" <<'JS'
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(process.env.TEMPEL_DB_PATH, { readOnly: true });
try {
  const row = db.prepare("SELECT state FROM secrets WHERE id = ?").get(process.argv[2]);
  if (row?.state !== "burned") throw new Error("Expected the probe secret to be burned");
  console.log("PASS persisted burn");
} finally {
  db.close();
}
JS
```

The `vault` volume holds the SQLite database and the `caddy-data` volume holds
TLS state. A regular `docker compose -f compose.staging.yaml down` preserves
both volumes. Use the same Compose project to reuse them on the next start.

## Launch evidence checklist

1. Record the candidate commit SHA, immutable image digest, previous known-good commit SHA, and previous image digest in the launch record.
2. Start the stack with `TEMPEL_STAGING_DOMAIN` and the exact candidate `TEMPEL_IMAGE` digest set, using `docker compose -f compose.staging.yaml up --wait`.
3. Confirm `https://$TEMPEL_STAGING_DOMAIN/api/health` answers `200` with `{"status":"ok","store":"file"}`.
4. Run the edge probe from the separate probing machine with `--edge` and `--evidence`. The required properties are in the [deploy verification contract](deploy-verification.md).
5. Copy the ID printed by `PASS POST 201` and run the persisted-burn database check shown above.
6. Archive the probe JSON, probe output, Node.js version, both commit SHAs, and the persisted-burn proof in the launch record outside the repository.

## Rollback path

Before exposing a new candidate, record the previous known-good commit SHA and image digest. To roll back, set `TEMPEL_IMAGE` to that previous immutable image reference and redeploy with the same Compose project so the `vault` and `caddy-data` volumes stay intact:

```sh
export TEMPEL_IMAGE=ghcr.io/rinopatrick/tempel@sha256:<previous-known-good-digest>
docker compose -f compose.staging.yaml up --wait
```

Then rerun health and the release probe before reopening traffic. Rollback must not depend on restoring unopened Secrets from a backup: [ADR-0002](adr/0002-unopened-secrets-may-be-lost-with-the-vault.md) accepts disaster loss of unopened Ciphertext, but ordinary rollback should preserve the vault volume. If a future schema change makes the old version incompatible with the vault, replacing the vault with an empty one is a destructive recovery action and requires explicit operator approval.

## Operational logging

Docker json-file logs are bounded in Compose. The canonical Caddy configuration deliberately does not enable access logs because normal URI access logs would record one-time Secret IDs in `/s/<id>` or `/api/secrets/<id>`. If an operator later enables access logs for debugging, those paths must be redacted or excluded before traffic is exposed; application error logs must never include plaintext or Fragment Keys.
