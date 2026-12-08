import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const DEFAULT_TARGET = "http://localhost:3111";
const ID_LEN = 22;
const POST_RATE_LIMIT = 10;
const INVALID_ENVELOPE_BODY = JSON.stringify({ ciphertext: "!", iv: "AAAAAAAAAAAAAAAA" });

const EXPECTED_CSP = {
  "default-src": "'self'",
  "style-src": "'self' 'unsafe-inline'",
  "img-src": "'self' data: blob:",
  "font-src": "'self'",
  "connect-src": "'self'",
  "frame-ancestors": "'none'",
  "base-uri": "'none'",
  "form-action": "'self'",
  "object-src": "'none'",
};

function usageError() {
  return new Error(
    "Usage: node scripts/live-probe.mjs [baseUrl] [--edge] [--origin <url>] [--evidence <file>]",
  );
}

export function parseLiveProbeArgs(argv) {
  const positional = [];
  let edge = false;
  let origin;
  let evidence;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--edge") {
      edge = true;
    } else if (arg === "--origin" || arg === "--evidence") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw usageError();
      i += 1;
      if (arg === "--origin") origin = value;
      else evidence = value;
    } else if (arg.startsWith("--origin=")) {
      origin = arg.slice("--origin=".length);
      if (!origin) throw usageError();
    } else if (arg.startsWith("--evidence=")) {
      evidence = arg.slice("--evidence=".length);
      if (!evidence) throw usageError();
    } else if (arg.startsWith("--")) {
      throw usageError();
    } else {
      positional.push(arg);
    }
  }

  if (positional.length > 1) throw usageError();
  const target = positional[0] ?? DEFAULT_TARGET;
  let base;
  try {
    base = new URL(target);
  } catch {
    throw usageError();
  }
  if (edge && base.protocol !== "https:") {
    throw new Error("The edge probe requires an HTTPS URL.");
  }
  if (origin !== undefined) {
    try {
      new URL(origin);
    } catch {
      throw usageError();
    }
  }

  return { target, edge, origin, evidence };
}

export function deriveOrigin(target) {
  const url = new URL(target);
  url.protocol = "http:";
  url.port = "3000";
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url.origin;
}

export async function writeProbeEvidence(evidence, path) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
}

function parseCsp(header) {
  const directives = {};
  for (const part of header.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives[name] = sources.join(" ");
  }
  return directives;
}

const DNS_ERROR_CODES = new Set(["ENOTFOUND", "EAI_AGAIN"]);

function fetchErrorCodes(error) {
  const codes = [];
  const seen = new Set();
  let current = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if (typeof current.code === "string") codes.push(current.code);
    current = current.cause;
  }
  return codes;
}

export async function runLiveProbe({
  target = DEFAULT_TARGET,
  edge = false,
  origin,
  fetchImpl = fetch,
  startedAt = new Date().toISOString(),
} = {}) {
  const base = new URL(target);
  if (edge && base.protocol !== "https:") {
    throw new Error("The edge probe requires an HTTPS URL.");
  }

  function request(path, init) {
    return fetchImpl(new URL(path, base), {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  }

  const body = JSON.stringify({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" });
  const keyBody = JSON.stringify({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", key: "k" });

  const results = [];
  function check(name, cond, detail) {
    results.push({ name, pass: Boolean(cond), detail });
  }

  const health = await request("/api/health");
  const healthJson = await health.json().catch(() => ({}));
  if (health.status !== 200 || healthJson.status !== "ok" || healthJson.store !== "file") {
    throw new Error(`Expected a healthy File Vault, got ${health.status} ${JSON.stringify(healthJson)}`);
  }
  check("health 200 ok file", true, `body=${JSON.stringify(healthJson)}`);

  if (edge) {
    const seed = await request("/api/seed-expired", { method: "POST" });
    const seedJson = await seed.json().catch(() => ({}));
    if (seed.status !== 404 || seedJson.error !== "unknown") {
      throw new Error(`Expected the seed route to be absent, got ${seed.status}`);
    }
    check("404 seed absent", true, `status=${seed.status}`);
  }

  const created = await request("/api/secrets", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  const createdJson = await created.json().catch(() => ({}));
  const id = createdJson?.id;
  if (created.status !== 201 || typeof id !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(id)) {
    throw new Error(`Expected a new secret ID, got ${created.status}`);
  }
  check("POST 201", true, `status=${created.status} id=${id}`);

  const head = await request(`/api/secrets/${id}`, { method: "HEAD" });
  check(
    "HEAD 405 Allow GET empty body",
    head.status === 405 && head.headers.get("allow") === "GET" && (await head.text()) === "",
    `status=${head.status} allow=${head.headers.get("allow")}`,
  );

  const first = await request(`/api/secrets/${id}`);
  const firstJson = await first.json().catch(() => ({}));
  check(
    "reveal 200 envelope",
    first.status === 200 && firstJson.ciphertext === "Y2k" && firstJson.iv === "AAAAAAAAAAAAAAAA",
    `status=${first.status} body=${JSON.stringify(firstJson)}`,
  );
  const firstCacheControl = first.headers.get("cache-control");
  check("reveal 200 no-store", firstCacheControl === "no-store", `cache-control=${firstCacheControl}`);

  const second = await request(`/api/secrets/${id}`);
  const secondJson = await second.json().catch(() => ({}));
  check(
    "reveal 410 burned",
    second.status === 410 && secondJson.reason === "burned",
    `status=${second.status} body=${JSON.stringify(secondJson)}`,
  );
  const secondCacheControl = second.headers.get("cache-control");
  check("reveal 410 no-store", secondCacheControl === "no-store", `cache-control=${secondCacheControl}`);

  const unknownId = "a".repeat(ID_LEN);
  const unknown = await request(`/api/secrets/${unknownId}`);
  const unknownJson = await unknown.json().catch(() => ({}));
  check(
    "404 unknown",
    unknown.status === 404 && unknownJson.error === "unknown",
    `status=${unknown.status} body=${JSON.stringify(unknownJson)}`,
  );

  const bad = await request("/api/secrets/bad___id");
  check("404 bad id", bad.status === 404, `status=${bad.status}`);

  const keyRejected = await request("/api/secrets", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: keyBody,
  });
  const keyJson = await keyRejected.json().catch(() => ({}));
  check(
    "400 key-rejected",
    keyRejected.status === 400 && keyJson.error === "key-rejected",
    `status=${keyRejected.status} body=${JSON.stringify(keyJson)}`,
  );

  if (edge) {
    async function postInvalid(headers = {}) {
      const response = await request("/api/secrets", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: INVALID_ENVELOPE_BODY,
      });
      await response.text().catch(() => "");
      return response;
    }

    let limited;
    const attempts = [];
    for (let i = 0; i < POST_RATE_LIMIT; i += 1) {
      limited = await postInvalid();
      attempts.push(limited.status);
      if (limited.status === 429) break;
    }
    const limitedRetryAfter = limited?.headers.get("retry-after");
    check(
      "429 real client after cap",
      limited?.status === 429 && limitedRetryAfter !== null,
      `status=${limited?.status} retry-after=${limitedRetryAfter} attempts=${attempts.join(",")}`,
    );

    const rotatedStatuses = [];
    const rotatedRetryAfter = [];
    for (const ip of ["198.51.100.10", "198.51.100.11", "198.51.100.12"]) {
      const response = await postInvalid({ "x-forwarded-for": ip });
      rotatedStatuses.push(response.status);
      rotatedRetryAfter.push(response.headers.get("retry-after"));
    }
    check(
      "rotated X-Forwarded-For cannot reset budget",
      rotatedStatuses.every((status) => status === 429) &&
        rotatedRetryAfter.every((value) => value !== null),
      `statuses=${rotatedStatuses.join(",")} retry-after=${rotatedRetryAfter.join(",")}`,
    );

    const spoofCases = [
      ["CF-Connecting-IP discarded", "cf-connecting-ip", "198.51.100.20"],
      ["X-Vercel-Forwarded-For discarded", "x-vercel-forwarded-for", "198.51.100.21"],
      ["X-Real-IP discarded", "x-real-ip", "198.51.100.22"],
    ];
    for (const [name, header, value] of spoofCases) {
      const response = await postInvalid({ [header]: value });
      const retryAfter = response.headers.get("retry-after");
      check(
        name,
        response.status === 429 && retryAfter !== null,
        `status=${response.status} retry-after=${retryAfter}`,
      );
    }

    const originTarget = origin ?? deriveOrigin(target);
    const originBase = new URL(originTarget);
    try {
      const response = await fetchImpl(new URL("/api/health", originBase), {
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
      const text = await response.text().catch(() => "");
      let json = {};
      try {
        json = JSON.parse(text);
      } catch {
        json = {};
      }
      const tempelHealth =
        typeof json.status === "string" && typeof json.store === "string";
      check(
        "origin not publicly reachable",
        !tempelHealth,
        `url=${originBase.origin} status=${response.status} tempel-health=${tempelHealth}`,
      );
    } catch (error) {
      const codes = fetchErrorCodes(error);
      const dnsFailure = codes.some((code) => DNS_ERROR_CODES.has(code));
      check(
        "origin not publicly reachable",
        !dnsFailure,
        `url=${originBase.origin} fetch-error=${error instanceof Error ? error.name : "unknown"} codes=${codes.join("+") || "none"}`,
      );
    }
  } else {
    // verify-release.sh seeds this past-expiry row directly in the isolated
    // SQLite vault before starting the probe.
    const expiredId = "e".repeat(ID_LEN);
    const expired = await request(`/api/secrets/${expiredId}`);
    const expiredJson = await expired.json().catch(() => ({}));
    check(
      "410 expired",
      expired.status === 410 && expiredJson.reason === "expired",
      `status=${expired.status} body=${JSON.stringify(expiredJson)}`,
    );

    // Give the isolated rate-limit check its own fixture IP budget.
    let limitedIsolated;
    for (let i = 0; i <= POST_RATE_LIMIT; i += 1) {
      limitedIsolated = await request("/api/secrets", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.99" },
        body,
      });
      await limitedIsolated.text();
    }
    const retryAfter = limitedIsolated.headers.get("retry-after");
    check("429 with Retry-After", limitedIsolated.status === 429 && retryAfter !== null,
      `status=${limitedIsolated.status} retry-after=${retryAfter}`);
  }

  // Security headers (#70): every page and API route, never X-Powered-By.
  // Exact production CSP values, so a dev build ('unsafe-eval') or a widened
  // source list fails the probe.
  for (const path of ["/", `/s/${"h".repeat(ID_LEN)}`, "/api/health"]) {
    const res = await request(path);
    await res.text().catch(() => "");
    const h = res.headers;
    const csp = parseCsp(h.get("content-security-policy") ?? "");
    const wrong = Object.keys({ ...EXPECTED_CSP, ...csp }).filter(
      (directive) => EXPECTED_CSP[directive] !== undefined && csp[directive] !== EXPECTED_CSP[directive],
    );
    const extra = Object.keys(csp).filter((directive) => EXPECTED_CSP[directive] === undefined && directive !== "script-src");
    const script = csp["script-src"] ?? "";
    const nonceMatch = script.match(/^'self' 'nonce-([A-Za-z0-9+/=]+)' 'strict-dynamic'( 'unsafe-eval')?$/);
    const scriptValid = Boolean(nonceMatch) && !script.includes("'unsafe-eval'");
    const expectsNoindex = path.startsWith("/s/") || path.startsWith("/api/");
    check(
      `security headers ${path}`,
      wrong.length === 0 && extra.length === 0 && scriptValid &&
        h.get("x-frame-options") === "DENY" &&
        h.get("x-content-type-options") === "nosniff" &&
        h.get("referrer-policy") === "no-referrer" &&
        h.get("permissions-policy")?.includes("camera=()") &&
        h.get("cross-origin-opener-policy") === "same-origin" &&
        h.get("cross-origin-resource-policy") === "same-origin" &&
        (!expectsNoindex || (h.get("x-robots-tag") ?? "").includes("noindex")) &&
        (!edge || h.get("strict-transport-security") === "max-age=31536000") &&
        !h.has("x-powered-by"),
      `csp-wrong=${JSON.stringify([...wrong, ...extra].map((directive) => `${directive}: ${csp[directive] ?? "(missing)"}`))} script=${script} xfo=${h.get("x-frame-options")} xcto=${h.get("x-content-type-options")} referrer=${h.get("referrer-policy")} hsts=${h.get("strict-transport-security")} powered-by=${h.get("x-powered-by")}`,
    );
  }

  return {
    schema: "tempel.live-probe.v1",
    mode: edge ? "edge" : "isolated",
    target: base.origin,
    origin: edge ? new URL(origin ?? deriveOrigin(target)).origin : null,
    startedAt,
    pass: results.every((result) => result.pass),
    runner: { node: process.version, platform: process.platform },
    checks: results,
  };
}
