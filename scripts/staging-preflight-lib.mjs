import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_HEALTH_BYTES = 16_384;

export const PREFLIGHT_USAGE = [
  "Usage: node scripts/staging-preflight.mjs <host> [--ssh] [--ssh-port <port>]",
  "Checks DNS, TCP 80/443 reachability, port conflicts, and any HTTPS service on 443 without deploying.",
  "Use a bare hostname. --ssh checks only the SSH banner, not login or Docker access.",
].join("\n");

const REMEDIATION = {
  dns: "Create or correct the hostname A/AAAA record so it points directly at the staging host, then retry after DNS propagation.",
  tcp80: "Open inbound TCP 80 in the cloud and host firewalls; Caddy needs it for ACME HTTP validation.",
  tcp443: "Open inbound TCP 443 in the cloud and host firewalls; Caddy serves the staging edge there.",
  port80: "Stop or move the existing TCP 80 listener, unless it belongs to the trusted Tempel edge being redeployed.",
  service443: "Stop or move any non-Tempel service on TCP 443, repair an existing Tempel edge certificate, or choose a different staging host. If nothing is deployed yet, fix TCP 443 reachability first.",
  ssh: "Start sshd and open its TCP port to the operator machine. This check verifies only the SSH banner, not key authentication or Docker access.",
};

function usageError() {
  return new Error(PREFLIGHT_USAGE);
}

export function isValidPreflightHost(host) {
  if (typeof host !== "string" || host.length === 0 || host.length > 253) return false;
  if (net.isIP(host) === 4) return true;
  return host.split(".").every((label) =>
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label),
  );
}

export function parseStagingPreflightArgs(argv) {
  const positional = [];
  let ssh = false;
  let sshPort = 22;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--ssh") {
      ssh = true;
    } else if (arg === "--ssh-port") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw usageError();
      sshPort = parsePort(value);
      i += 1;
    } else if (arg.startsWith("--ssh-port=")) {
      sshPort = parsePort(arg.slice("--ssh-port=".length));
    } else if (arg.startsWith("--")) {
      throw usageError();
    } else {
      positional.push(arg);
    }
  }

  if (help) return { help, host: null, ssh, sshPort };
  if (positional.length !== 1 || !isValidPreflightHost(positional[0])) throw usageError();
  return { help, host: positional[0], ssh, sshPort };
}

function parsePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw usageError();
  return port;
}

export async function probeTcp(host, port, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let finished = false;
    const socket = net.connect({ host, port });
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ state: "timeout" }), timeoutMs);

    socket.on("connect", () => finish({ state: "open" }));
    socket.on("error", (error) => {
      finish({ state: "error", code: error.code ?? "unknown", message: error.message });
    });
  });
}

export async function probeSshBanner(host, port, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let finished = false;
    let connected = false;
    let banner = "";
    const socket = net.connect({ host, port });
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const finishBanner = () => {
      const rawLine = banner.split(/\r?\n/, 1)[0]?.trim() ?? "";
      const line = rawLine.replace(/[^\x20-\x7e]/g, "?");
      finish({ state: "banner", banner: line, valid: rawLine.startsWith("SSH-") });
    };
    const timer = setTimeout(() => {
      if (banner) finishBanner();
      else finish({ state: connected ? "no-banner" : "timeout" });
    }, timeoutMs);

    socket.on("connect", () => {
      connected = true;
    });
    socket.on("data", (chunk) => {
      banner = `${banner}${chunk.toString("utf8")}`.slice(0, 512);
      if (banner.includes("\n")) finishBanner();
    });
    socket.on("error", (error) => {
      finish({ state: "error", code: error.code ?? "unknown", message: error.message });
    });
    socket.on("close", () => {
      if (!finished && banner) finishBanner();
      else if (!finished) finish({ state: connected ? "no-banner" : "closed" });
    });
  });
}

export async function probeHttpsHealth(host, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      resolve(result);
    };

    const request = https.request(
      {
        host,
        port: 443,
        path: "/api/health",
        method: "GET",
        agent: false,
        rejectUnauthorized: false,
        headers: {
          accept: "application/json",
          "user-agent": "tempel-staging-preflight",
        },
      },
      (response) => {
        const chunks = [];
        let remaining = MAX_HEALTH_BYTES;
        let received = 0;
        response.on("data", (chunk) => {
          received += chunk.length;
          if (remaining > 0) {
            const accepted = chunk.subarray(0, remaining);
            chunks.push(accepted);
            remaining -= accepted.length;
          }
        });
        response.on("end", () => {
          finish({
            state: "response",
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
            truncated: received > MAX_HEALTH_BYTES,
            tlsAuthorized: response.socket?.authorized === true,
          });
        });
        response.on("error", (error) => {
          finish({ state: "error", code: error.code ?? "unknown", message: error.message });
        });
      },
    );

    request.setTimeout(timeoutMs, () => {
      const error = new Error("HTTPS health probe timed out");
      error.code = "ETIMEDOUT";
      request.destroy(error);
    });
    request.on("error", (error) => {
      finish({ state: "error", code: error.code ?? "unknown", message: error.message });
    });
    request.end();
  });
}

export function classifyHttpsHealth(result) {
  if (result.state !== "response") {
    return {
      kind: "unknown",
      tlsAuthorized: false,
      detail: `state=${result.state} code=${result.code ?? "none"}`,
    };
  }

  let json = null;
  try {
    json = JSON.parse(result.body);
  } catch {
    json = null;
  }
  const tempelHealth =
    json &&
    ((json.status === "ok" && result.status === 200) ||
      (json.status === "unavailable" && result.status === 503)) &&
    (json.store === "file" || json.store === "memory");
  if (tempelHealth) {
    return {
      kind: "tempel",
      tlsAuthorized: result.tlsAuthorized,
      detail: `http=${result.status} health-status=${json.status} store=${json.store} tls-authorized=${result.tlsAuthorized}`,
    };
  }
  return {
    kind: "other",
    tlsAuthorized: result.tlsAuthorized,
    detail: `http=${result.status} body-is-not-tempel-health tls-authorized=${result.tlsAuthorized}`,
  };
}

function tcpPass(result) {
  return result.state === "open" || (result.state === "error" && result.code === "ECONNREFUSED");
}

function tcpDetail(result) {
  if (result.state === "open") return "state=open";
  if (result.state === "error" && result.code === "ECONNREFUSED") {
    return "state=refused (host network reached; no listener yet)";
  }
  return `state=${result.state} code=${result.code ?? "none"}`;
}

function formatAddresses(addresses) {
  return addresses
    .map(({ address, family }) => `${address}/v${family}`)
    .filter((value, index, all) => all.indexOf(value) === index)
    .join(",");
}

export async function runStagingPreflight({
  host,
  ssh = false,
  sshPort = 22,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  lookupImpl = dns.lookup,
  probeTcpImpl = probeTcp,
  probeHttpsHealthImpl = probeHttpsHealth,
  probeSshBannerImpl = probeSshBanner,
  startedAt = new Date().toISOString(),
}) {
  const checks = [];
  function check(name, pass, detail, remediation) {
    checks.push({ name, pass: Boolean(pass), detail, remediation });
  }

  let addresses;
  try {
    addresses = await lookupImpl(host, { all: true, verbatim: true });
    check(
      "dns resolution",
      addresses.length > 0,
      addresses.length > 0 ? `addresses=${formatAddresses(addresses)}` : "no addresses returned",
      REMEDIATION.dns,
    );
  } catch (error) {
    addresses = [];
    check(
      "dns resolution",
      false,
      `error=${error.code ?? "unknown"} ${error.message}`,
      REMEDIATION.dns,
    );
  }

  const dependentNetworkChecks = [
    ["tcp 80 network path", 80, REMEDIATION.tcp80],
    ["tcp 443 network path", 443, REMEDIATION.tcp443],
  ];
  const tcpResults = new Map();

  if (addresses.length === 0) {
    for (const [name, , remediation] of dependentNetworkChecks) {
      check(name, false, "not run because dns resolution failed", remediation);
    }
    check("443 service state", false, "not run because dns resolution failed", REMEDIATION.service443);
    check("80 port availability", false, "not run because dns resolution failed", REMEDIATION.port80);
    if (ssh) {
      check(`ssh ${sshPort} banner`, false, "not run because dns resolution failed", REMEDIATION.ssh);
    }
  } else {
    const networkProbes = Promise.all(
      dependentNetworkChecks.map(async ([, port]) => [
        port,
        await probeTcpImpl(host, port, { timeoutMs }),
      ]),
    );
    const sshProbe = ssh ? probeSshBannerImpl(host, sshPort, { timeoutMs }) : null;
    for (const [port, result] of await networkProbes) {
      tcpResults.set(port, result);
    }
    const tcp80 = tcpResults.get(80);
    const tcp443 = tcpResults.get(443);

    for (const [name, port, remediation] of dependentNetworkChecks) {
      const result = tcpResults.get(port);
      check(name, tcpPass(result), tcpDetail(result), remediation);
    }

    let trustedTempelEdge = false;
    if (!tcpPass(tcp443)) {
      check("443 service state", false, "inconclusive because tcp 443 is unreachable", REMEDIATION.service443);
    } else if (tcp443.state !== "open") {
      check("443 service state", true, "nothing listening on tcp 443", REMEDIATION.service443);
    } else {
      const health = classifyHttpsHealth(await probeHttpsHealthImpl(host, { timeoutMs }));
      trustedTempelEdge = health.kind === "tempel" && health.tlsAuthorized;
      const serviceState = health.kind === "tempel"
        ? `existing tempel instance${health.tlsAuthorized ? "" : " with an untrusted TLS certificate"}`
        : "something else or unrecognized";
      check(
        "443 service state",
        trustedTempelEdge,
        `${serviceState} (${health.detail})`,
        REMEDIATION.service443,
      );
    }

    if (!tcpPass(tcp80)) {
      check("80 port availability", false, "inconclusive because tcp 80 is unreachable", REMEDIATION.port80);
    } else if (tcp80.state !== "open") {
      check("80 port availability", true, "nothing listening on tcp 80", REMEDIATION.port80);
    } else {
      check(
        "80 port availability",
        trustedTempelEdge,
        trustedTempelEdge
          ? "existing listener accepted because a trusted tempel edge is present"
          : "an existing listener already occupies tcp 80",
        REMEDIATION.port80,
      );
    }

    if (ssh) {
      const sshResult = await sshProbe;
      const pass = sshResult?.state === "banner" && sshResult.valid;
      const detail = sshResult?.state === "banner"
        ? `banner=${sshResult.banner || "(empty)"} auth=not-tested`
        : `state=${sshResult?.state ?? "missing"} code=${sshResult?.code ?? "none"}`;
      check(`ssh ${sshPort} banner`, pass, detail, REMEDIATION.ssh);
    }
  }

  return {
    schema: "tempel.staging-preflight.v1",
    host,
    startedAt,
    pass: checks.every((result) => result.pass),
    runner: { node: process.version, platform: process.platform },
    checks,
  };
}
