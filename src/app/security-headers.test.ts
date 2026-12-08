import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";

// Next matches header sources with this compiled path-to-regexp.
const { pathToRegexp } = createRequire(import.meta.url)(
  "next/dist/compiled/path-to-regexp",
) as { pathToRegexp: (source: string) => RegExp };

const REVEAL_PATH = `/s/${"a".repeat(22)}`;
const ROUTES = ["/", REVEAL_PATH, "/api/secrets", "/api/health"];

async function headersFor(path: string): Promise<Record<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? [];
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (!pathToRegexp(rule.source).test(path)) continue;
    for (const { key, value } of rule.headers) out[key.toLowerCase()] = value;
  }
  return out;
}

function directives(csp: string): Map<string, string> {
  return new Map(
    csp
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => [d.split(/\s+/)[0], d] as const),
  );
}

describe("security headers (#70)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("drops the X-Powered-By header", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it.each(ROUTES)("sends the hardening headers on %s", async (path) => {
    const headers = await headersFor(path);
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(headers["content-security-policy"]).toBeUndefined();
  });

});
