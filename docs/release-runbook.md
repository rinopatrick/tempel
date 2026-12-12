# v1.0.0 release runbook

Run in bash from the operator/probing checkout. Commands starting with `ssh` execute on the staging host. Assumption: key-based OpenSSH reaches the host as `$SSH_HOST`; `staging-preflight --ssh` verifies only the SSH TCP banner, not login or Docker authorization.

1. Set shell safety and release-specific names. Edit the host values before pasting:

   ```sh
   set -euo pipefail
   export STAGING_HOST=staging.example.com
   export SSH_HOST="deploy@$STAGING_HOST"
   export RELEASE=v1.0.0
   ```

2. Select the green master tip and require one successful CI run for that exact commit:

   ```sh
   git fetch origin
   export COMMIT="$(git rev-parse origin/master)"
   export RUN_ID="$(gh run list --workflow ci.yml --branch master --commit "$COMMIT" --event push --status success --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
   test -n "$RUN_ID"
   printf 'candidate=%s ci-run=%s\n' "$COMMIT" "$RUN_ID"
   ```

3. Resolve the immutable CI image. CI publishes master images as `ghcr.io/rinopatrick/tempel:sha-<full-commit>` (`type=sha,format=long`); the image job's `Record image digest` step writes the immutable `image-digest` value. Extract that exact value from the job log, then verify the commit tag resolves to it. Record the previous known-good digest before continuing:

   ```sh
   export JOB_ID="$(gh api "repos/rinopatrick/tempel/actions/runs/$RUN_ID/jobs" --jq '.jobs[] | select(.name == "image") | .id')"
   test -n "$JOB_ID"
   export DIGEST="$(gh run view --job "$JOB_ID" --log | sed -nE 's/.*image-digest=(sha256:[0-9a-f]{64}).*/\1/p' | tail -n 1)"
   test "${#DIGEST}" -eq 71
   export IMAGE_TAG="ghcr.io/rinopatrick/tempel:sha-$COMMIT"
   test "$(docker buildx imagetools inspect "$IMAGE_TAG" | awk '/^Digest:/ {print $2; exit}')" = "$DIGEST"
   export TEMPEL_IMAGE="ghcr.io/rinopatrick/tempel@$DIGEST"
   printf 'image=%s\n' "$TEMPEL_IMAGE"
   ```

4. Provision a Linux host with Docker and Compose v2. Open inbound TCP 80 and 443, do not put another proxy in front of Caddy, and verify access:

   ```sh
   ssh "$SSH_HOST" 'docker version --format "{{.Server.Version}}" && docker compose version'
   ```

5. Point the bare staging hostname's A or AAAA record directly at that host and wait for DNS propagation.

6. Copy the Compose project, including the Caddy edge/TLS configuration described in [staging](staging.md):

   ```sh
   ssh "$SSH_HOST" 'mkdir -p ~/tempel-staging/deploy'
   scp compose.staging.yaml "$SSH_HOST:~/tempel-staging/compose.staging.yaml"
   scp deploy/Caddyfile "$SSH_HOST:~/tempel-staging/deploy/Caddyfile"
   ```

7. Run preflight before deploying. For a first deployment, `state=refused` on 80/443 is a pass because the host network path answered and no listener is expected; `443 service state` and `80 port availability` should report nothing. An existing Tempel instance with a trusted certificate is acceptable for redeployment. Anything else on 443 is a conflict.

   ```sh
   node scripts/staging-preflight.mjs "$STAGING_HOST" --ssh
   ```

8. Deploy the immutable image. Caddy terminates TLS, owns client-IP forwarding headers, and is the only published port:

   ```sh
   ssh "$SSH_HOST" "cd ~/tempel-staging && TEMPEL_STAGING_DOMAIN='$STAGING_HOST' TEMPEL_IMAGE='$TEMPEL_IMAGE' docker compose -f compose.staging.yaml up --wait"
   ```

9. Confirm File Vault health; the body must be `{"status":"ok","store":"file"}`:

   ```sh
   curl --fail --silent --show-error "https://$STAGING_HOST/api/health"
   printf '\n'
   ```

10. Run the edge probe from this separate probing machine and capture both evidence JSON and console output. The probe consumes the probing IP's POST budget; wait for the rate-limit window before rerunning from that address.

    ```sh
    export PROBE_LOG="/tmp/tempel-edge-probe-$COMMIT.log"
    export PROBE_EVIDENCE="/tmp/tempel-edge-probe-$COMMIT.json"
    node scripts/live-probe.mjs "https://$STAGING_HOST" --edge \
      --origin "http://$STAGING_HOST:3000" \
      --evidence "$PROBE_EVIDENCE" 2>&1 | tee "$PROBE_LOG"
    PROBE_ID="$(sed -nE 's/^PASS POST 201 :: status=201 id=([A-Za-z0-9_-]{22}).*/\1/p' "$PROBE_LOG" | head -n 1)"
    test "${#PROBE_ID}" -eq 22
    ```

11. Prove the probe secret's burn persisted in the SQLite vault:

    ```sh
    ssh "$SSH_HOST" "cd ~/tempel-staging && docker compose -f compose.staging.yaml exec -T app node --input-type=module - '$PROBE_ID'" <<'JS'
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

12. Archive `$PROBE_EVIDENCE`, `$PROBE_LOG`, the Node.js version, candidate and previous known-good commits, and both image digests in the launch record outside the repository. Rollback note: set `TEMPEL_IMAGE` to the previous known-good immutable digest and rerun step 8; do not use `down -v`, because the `vault` and `caddy-data` volumes must survive ordinary rollback.

13. Tag only if staging is green and master has not moved. The tag run publishes the `v1.0.0` image tag (`type=ref,event=tag`):

    ```sh
    git fetch origin
    test "$(git rev-parse origin/master)" = "$COMMIT"
    git tag -a "$RELEASE" "$COMMIT" -m "$RELEASE"
    git push origin "$RELEASE"
    ```
