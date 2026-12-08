// @vitest-environment node

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  deriveOrigin,
  parseLiveProbeArgs,
  runLiveProbe,
  writeProbeEvidence,
} from "./live-probe-lib.mjs";

const ID = "g".repeat(22);

function securityHeaders() {
  return {
    "content-security-policy": [
      "default-src 'self'",
      "script-src 'self' 'nonce-AAAAAAAAAAAAAAAAAAAAAA==' 'strict-dynamic'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "x-robots-tag": "noindex, nofollow",
    "strict-transport-security": "max-age=31536000",
  };
}

function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function createEdgeFetch({
  trustSpoofedHeaders = false,
  exposeOrigin = false,
  originErrorCode = "ECONNREFUSED",
} = {}) {
  const calls = [];
  const postBuckets = new Map();
  const realClient = "203.0.113.7";
  let created = false;
  let revealed = false;

  function clientIp(headers) {
    if (!trustSpoofedHeaders) return realClient;
    const firstForwarded = headers["x-forwarded-for"]?.split(",")[0]?.trim();
    return (
      headers["cf-connecting-ip"] ??
      headers["x-vercel-forwarded-for"]?.split(",")[0]?.trim() ??
      firstForwarded ??
      headers["x-real-ip"] ??
      realClient
    );
  }

  async function fakeFetch(url, init = {}) {
    const target = new URL(url);
    const headers = init.headers ?? {};
    calls.push({ url: target, method: init.method ?? "GET", headers });

    if (target.protocol === "http:" && target.port === "3000") {
      if (exposeOrigin) {
        return jsonResponse(200, { status: "ok", store: "file" });
      }
      const cause = Object.assign(new Error("origin fetch failed"), { code: originErrorCode });
      throw new TypeError("fetch failed", { cause });
    }

    if (target.pathname === "/api/health") {
      return jsonResponse(200, { status: "ok", store: "file" }, securityHeaders());
    }
    if (target.pathname === "/api/seed-expired") {
      return jsonResponse(404, { error: "unknown" });
    }
    if (target.pathname === "/api/secrets" && init.method === "POST") {
      const ip = clientIp(headers);
      const hits = (postBuckets.get(ip) ?? 0) + 1;
      postBuckets.set(ip, hits);
      if (hits > 10) {
        return jsonResponse(429, { error: "rate-limited" }, { "retry-after": "42" });
      }
      const body = JSON.parse(init.body);
      if ("key" in body) return jsonResponse(400, { error: "key-rejected" });
      if (body.ciphertext === "Y2k" && body.iv === "AAAAAAAAAAAAAAAA" && !created) {
        created = true;
        return jsonResponse(201, { id: ID });
      }
      return jsonResponse(400, { error: "bad-envelope" });
    }
    if (target.pathname === `/api/secrets/${ID}`) {
      if (init.method === "HEAD") {
        return new Response(null, { status: 405, headers: { allow: "GET" } });
      }
      if (!revealed) {
        revealed = true;
        return jsonResponse(
          200,
          { ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" },
          { "cache-control": "no-store" },
        );
      }
      return jsonResponse(
        410,
        { error: "gone", reason: "burned" },
        { "cache-control": "no-store" },
      );
    }
    if (target.pathname.startsWith("/api/secrets/")) {
      return jsonResponse(404, { error: "unknown" });
    }
    return new Response("<html></html>", { status: 200, headers: securityHeaders() });
  }

  return { calls, fakeFetch };
}

function checkMap(evidence) {
  return Object.fromEntries(evidence.checks.map((check) => [check.name, check]));
}

describe("live probe arguments", () => {
  it("parses edge, origin, and evidence options", () => {
    expect(
      parseLiveProbeArgs([
        "https://edge.example.test",
        "--edge",
        "--origin",
        "http://192.0.2.10:3000",
        "--evidence",
        "evidence.json",
      ]),
    ).toEqual({
      target: "https://edge.example.test",
      edge: true,
      origin: "http://192.0.2.10:3000",
      evidence: "evidence.json",
    });
  });

  it("rejects a non-HTTPS edge target", () => {
    expect(() => parseLiveProbeArgs(["http://edge.example.test", "--edge"])).toThrow(
      "The edge probe requires an HTTPS URL.",
    );
  });

  it("derives the staging default origin candidate", () => {
    expect(deriveOrigin("https://staging.example.test")).toBe(
      "http://staging.example.test:3000",
    );
  });
});

describe("edge deploy-boundary probe", () => {
  it("passes when the edge pins the real client and discards spoofed headers", async () => {
    const { calls, fakeFetch } = createEdgeFetch();
    const evidence = await runLiveProbe({
      target: "https://edge.example.test",
      edge: true,
      origin: "http://edge.example.test:3000",
      fetchImpl: fakeFetch,
      startedAt: "2026-12-03T00:00:00.000Z",
    });

    expect(evidence.schema).toBe("tempel.live-probe.v1");
    expect(evidence.mode).toBe("edge");
    expect(evidence.target).toBe("https://edge.example.test");
    expect(evidence.origin).toBe("http://edge.example.test:3000");
    expect(evidence.startedAt).toBe("2026-12-03T00:00:00.000Z");
    expect(evidence.pass).toBe(true);

    const checks = checkMap(evidence);
    for (const name of [
      "429 real client after cap",
      "rotated X-Forwarded-For cannot reset budget",
      "CF-Connecting-IP discarded",
      "X-Vercel-Forwarded-For discarded",
      "X-Real-IP discarded",
      "origin not publicly reachable",
    ]) {
      expect(checks[name]?.pass, name).toBe(true);
    }

    const rotated = calls.filter(
      (call) =>
        call.method === "POST" &&
        typeof call.headers["x-forwarded-for"] === "string" &&
        call.headers["x-forwarded-for"].startsWith("198.51.100."),
    );
    expect(rotated).toHaveLength(3);
  });

  it("fails when spoofed forwarding headers can reset the budget", async () => {
    const { fakeFetch } = createEdgeFetch({ trustSpoofedHeaders: true });
    const evidence = await runLiveProbe({
      target: "https://edge.example.test",
      edge: true,
      origin: "http://edge.example.test:3000",
      fetchImpl: fakeFetch,
    });

    const checks = checkMap(evidence);
    expect(evidence.pass).toBe(false);
    expect(checks["429 real client after cap"].pass).toBe(true);
    expect(checks["rotated X-Forwarded-For cannot reset budget"].pass).toBe(false);
    expect(checks["CF-Connecting-IP discarded"].pass).toBe(false);
    expect(checks["X-Vercel-Forwarded-For discarded"].pass).toBe(false);
    expect(checks["X-Real-IP discarded"].pass).toBe(false);
  });

  it("fails when the direct origin exposes the Tempel health response", async () => {
    const { fakeFetch } = createEdgeFetch({ exposeOrigin: true });
    const evidence = await runLiveProbe({
      target: "https://edge.example.test",
      edge: true,
      origin: "http://edge.example.test:3000",
      fetchImpl: fakeFetch,
    });

    const checks = checkMap(evidence);
    expect(evidence.pass).toBe(false);
    expect(checks["origin not publicly reachable"].pass).toBe(false);
  });

  it("does not treat an origin DNS failure as proof of isolation", async () => {
    const { fakeFetch } = createEdgeFetch({ originErrorCode: "ENOTFOUND" });
    const evidence = await runLiveProbe({
      target: "https://edge.example.test",
      edge: true,
      origin: "http://edge.example.test:3000",
      fetchImpl: fakeFetch,
    });

    const checks = checkMap(evidence);
    expect(evidence.pass).toBe(false);
    expect(checks["origin not publicly reachable"].pass).toBe(false);
  });
});

describe("probe evidence", () => {
  it("writes launch evidence JSON with check details", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tempel-probe-evidence-"));
    try {
      const path = join(directory, "nested", "evidence.json");
      const evidence = {
        schema: "tempel.live-probe.v1",
        mode: "edge",
        target: "https://edge.example.test",
        origin: "http://edge.example.test:3000",
        startedAt: "2026-12-03T00:00:00.000Z",
        pass: true,
        runner: { node: "v22.x.x", platform: "test" },
        checks: [
          {
            name: "429 real client after cap",
            pass: true,
            detail: "status=429 retry-after=42",
          },
        ],
      };

      await writeProbeEvidence(evidence, path);

      expect(JSON.parse(await readFile(path, "utf8"))).toEqual(evidence);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
