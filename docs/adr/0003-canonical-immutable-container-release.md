# ADR-0003 — Canonical immutable container release

Date: 2026-12-08. Status: accepted.

## Context

ADR-0001 defined the single-host topology but left the application artifact ambiguous: operators could either build and run Node directly on the host or use the Docker Compose stack. Those paths can drift through different dependency, base-image, and build environments.

## Decision

The canonical release artifact is the Docker image built once in CI and published to GitHub Container Registry. Routine deployments use the exact image digest recorded by CI, with the Compose stack supplying process, volume, network, and proxy shape. Pull requests build the image without pushing it; pushes to `master` and version tags publish immutable commit-SHA and release tags. Local `npm run build` and `next start` remain development and verification tools, not the production deployment contract.

The application container runs as the existing non-root `node` user with a read-only root filesystem, dropped capabilities, no new privileges, bounded Docker logs, writable tmpfs only for transient runtime cache/temp files, and the persistent vault volume as the only durable application write path.

## Consequences

Rollback is selecting the previous known-good image digest while preserving the vault volume. Docker base images are pinned by digest and move through dependency update automation. The bare-node production command is removed from the public deployment contract. CI must remain able to build the image before a release is tagged.
