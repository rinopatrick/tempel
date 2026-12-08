<img src="assets/logo.svg" width="480" alt="Tempel logo">

# tempel

Send a secret. The link burns on first open.

Tempel shares passwords and API keys through links that work once. Your browser encrypts the secret with AES-256-GCM before it leaves your machine. The server stores only ciphertext. The key travels in the URL fragment, and browsers never send fragments to servers. Under the unmodified deployed application, the server never receives your plaintext secret or key. The create endpoint rejects any body that contains `key` or `plaintext`, so plaintext has no intended path to the server. This does not protect against a malicious or compromised server serving altered JavaScript.

## How a secret flows

1. You type a secret and pick an expiry of 1, 6, or 24 hours.
2. The browser encrypts it and POSTs `{ ciphertext, iv, ttlSeconds }` to `/api/secrets`. The server answers `201 { id }`.
3. The browser builds `${origin}/s/${id}#${key}` and shows the link. Copy it and send it through any channel.
4. The recipient opens the link. The page fetches `/api/secrets/${id}` and decrypts the answer locally with the fragment key.
5. The first read burns the server row in one atomic step. The next open gets `410 { error: "gone", reason: "burned" }`. A link left unopened past its TTL gets `410` with reason `"expired"`.

Every secret runs `created → viewable → burned`, or `created → expired`. `burned` and `expired` are terminal lifecycle states; a later bounded purge can remove their tombstones, after which the same ID is unknown and returns `404` rather than `410`.

On each new store, SQLite clears a batch of expired envelopes and removes a batch of tombstones at least seven days past the burn or expiry. Once removed, the link returns `404` instead of `410`. There is no background cleanup.

## Abuse limits

Each IP gets 10 creates and 60 reveals per minute. Past the cap the API answers `429` with a `Retry-After` header. The canonical proxy owns `x-forwarded-for`; the app ignores other platform client-IP headers even if they arrive. IPv6 clients share one `/64` budget. Run behind the proxy specified in `docs/adr/0001-deploy-target-and-release.md` and `docs/adr/0004-trusted-client-identity.md`.

Create accepts only an `application/json` envelope. The browser rejects plaintext over 16 KiB before encryption; the server independently bounds the streamed body at 32 KiB, requires canonical unpadded base64url, and requires the AES-GCM IV to decode to exactly 12 bytes.

## Run it locally

You need Node 22.13+ (minimum) and npm. This is the first Node 22 release
that loads `node:sqlite` without an experimental flag.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000` and create a secret. Open the link it returns in a second tab. That tab burns the link. Reload it and you get the burned page.

## Checks

See the [v1 threat model and security launch gate](docs/security-acceptance.md).

```sh
npx tsc --noEmit
npm test -- --run
npm run test:browser
```

## Ship it

The canonical production artifact is the CI-built Docker image behind the trusted TLS proxy described in [ADR-0001](docs/adr/0001-deploy-target-and-release.md) and [ADR-0003](docs/adr/0003-canonical-immutable-container-release.md). Deploy the exact GHCR image digest recorded by CI; do not rebuild on the production host. SQLite lives on the persistent `vault` volume.

Before a release:

```sh
npm ci
npx tsc --noEmit
npm test -- --run
npm run build
npm run test:browser
bash scripts/verify-release.sh
```

The [staging setup](docs/staging.md) runs the Compose stack behind Caddy and includes the [edge checks](docs/security-acceptance.md#launch-gate). For staging development, `docker compose -f compose.staging.yaml up --build --wait` builds locally. For release deployment, set `TEMPEL_IMAGE` to the exact immutable image reference (including digest) and deploy with the same Compose project so the vault volume survives rollback and redeploy.

`GET /api/health` answers `200 { "status": "ok", "store": "file" }` for a
healthy production File Vault, or `503 { "status": "unavailable", "store": "file" }`
if it cannot initialize. A running memory store reports `"store": "memory"`.

| Variable | Meaning |
|---|---|
| `TEMPEL_DB_PATH` | SQLite file path. Defaults to `data/secrets.db`. |
| `TEMPEL_STORE` | Set to `memory` for dev only. Leave unset in production. |
| `TEMPEL_IMAGE` | Exact image reference for an immutable release deployment. |
| `PORT` | Port that `next start` binds. |

## Stack

Next.js 15 and React 19 for the app. Tailwind CSS 4 for styling. `node:sqlite` for the store. AES-256-GCM through WebCrypto in the browser. Vitest for tests.
