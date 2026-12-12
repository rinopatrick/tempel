// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  classifyHttpsHealth,
  isValidPreflightHost,
  parseStagingPreflightArgs,
  runStagingPreflight,
} from "./staging-preflight-lib.mjs";

function passingNetwork() {
  return {
    lookupImpl: async () => [{ address: "192.0.2.10", family: 4 }],
    probeTcpImpl: async () => ({ state: "error", code: "ECONNREFUSED" }),
    probeSshBannerImpl: async () => ({
      state: "banner",
      banner: "SSH-2.0-OpenSSH_9.6",
      valid: true,
    }),
  };
}

describe("staging preflight arguments", () => {
  it("parses host and ssh options", () => {
    expect(parseStagingPreflightArgs(["staging.example.test", "--ssh", "--ssh-port", "2222"])).toEqual({
      help: false,
      host: "staging.example.test",
      ssh: true,
      sshPort: 2222,
    });
  });

  it("rejects missing, formatted, or unknown arguments", () => {
    for (const argv of [
      [],
      ["https://staging.example.test"],
      ["staging.example.test:443"],
      ["staging.example.test", "--unknown"],
    ]) {
      expect(() => parseStagingPreflightArgs(argv)).toThrow("Usage:");
    }
  });

  it("accepts bare hostnames and IPv4 literals only", () => {
    expect(isValidPreflightHost("staging.example.test")).toBe(true);
    expect(isValidPreflightHost("localhost")).toBe(true);
    expect(isValidPreflightHost("127.0.0.1")).toBe(true);
    expect(isValidPreflightHost("bad_host")).toBe(false);
    expect(isValidPreflightHost("::1")).toBe(false);
  });
});

describe("staging preflight checks", () => {
  it("passes a new host with reachable network paths, no 443 listener, and SSH banner", async () => {
    const result = await runStagingPreflight({
      host: "staging.example.test",
      ssh: true,
      startedAt: "2026-12-03T00:00:00.000Z",
      ...passingNetwork(),
    });

    expect(result.schema).toBe("tempel.staging-preflight.v1");
    expect(result.pass).toBe(true);
    expect(Object.fromEntries(result.checks.map((check) => [check.name, check.pass]))).toEqual({
      "dns resolution": true,
      "tcp 80 network path": true,
      "tcp 443 network path": true,
      "443 service state": true,
      "80 port availability": true,
      "ssh 22 banner": true,
    });
    expect(result.checks.find((check) => check.name === "443 service state")?.detail).toContain(
      "nothing listening",
    );
  });

  it("passes an existing tempel instance on 443", async () => {
    const result = await runStagingPreflight({
      host: "staging.example.test",
      lookupImpl: async () => [{ address: "192.0.2.10", family: 4 }],
      probeTcpImpl: async () => ({ state: "open" }),
      probeHttpsHealthImpl: async () => ({
        state: "response",
        status: 200,
        body: JSON.stringify({ status: "ok", store: "file" }),
        tlsAuthorized: true,
      }),
    });

    expect(result.pass).toBe(true);
    expect(result.checks.find((check) => check.name === "443 service state")?.detail).toContain(
      "existing tempel instance",
    );
  });

  it("fails an existing tempel instance with an untrusted TLS certificate", async () => {
    const result = await runStagingPreflight({
      host: "staging.example.test",
      lookupImpl: async () => [{ address: "192.0.2.10", family: 4 }],
      probeTcpImpl: async () => ({ state: "open" }),
      probeHttpsHealthImpl: async () => ({
        state: "response",
        status: 200,
        body: JSON.stringify({ status: "ok", store: "file" }),
        tlsAuthorized: false,
      }),
    });

    const service = result.checks.find((check) => check.name === "443 service state");
    expect(result.pass).toBe(false);
    expect(service?.pass).toBe(false);
    expect(service?.detail).toContain("untrusted TLS certificate");
  });

  it("fails when something other than tempel occupies 443", async () => {
    const result = await runStagingPreflight({
      host: "staging.example.test",
      lookupImpl: async () => [{ address: "192.0.2.10", family: 4 }],
      probeTcpImpl: async () => ({ state: "open" }),
      probeHttpsHealthImpl: async () => ({
        state: "response",
        status: 200,
        body: "<html>proxy admin</html>",
        tlsAuthorized: true,
      }),
    });

    const service = result.checks.find((check) => check.name === "443 service state");
    expect(result.pass).toBe(false);
    expect(service?.pass).toBe(false);
    expect(service?.detail).toContain("something else or unrecognized");
    expect(service?.remediation).toContain("Stop or move");
    expect(result.checks.find((check) => check.name === "80 port availability")?.pass).toBe(false);
  });

  it("fails dependent checks when DNS does not resolve", async () => {
    const error = new Error("not found");
    error.code = "ENOTFOUND";
    const result = await runStagingPreflight({
      host: "missing.example.test",
      ssh: true,
      lookupImpl: async () => {
        throw error;
      },
    });

    expect(result.pass).toBe(false);
    expect(result.checks.every((check) => check.pass === false)).toBe(true);
  });
});

describe("HTTPS health classification", () => {
  it("recognizes the tempel health shape", () => {
    expect(
      classifyHttpsHealth({
        state: "response",
        status: 503,
        body: JSON.stringify({ status: "unavailable", store: "file" }),
        tlsAuthorized: false,
      }),
    ).toMatchObject({ kind: "tempel" });
  });
});
