import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./security/csp";

describe("contentSecurityPolicy", () => {
  it("uses a per-request nonce with strict-dynamic scripts", () => {
    const first = contentSecurityPolicy("nonce-one", false);
    const second = contentSecurityPolicy("nonce-two", false);
    expect(first).toContain("script-src 'self' 'nonce-nonce-one' 'strict-dynamic'");
    expect(second).toContain("script-src 'self' 'nonce-nonce-two' 'strict-dynamic'");
    expect(first).not.toBe(second);
    const script = first.split(";").map((part) => part.trim()).find((part) => part.startsWith("script-src")) ?? "";
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(first).toContain("object-src 'none'");
    expect(first).toContain("frame-ancestors 'none'");
    expect(first).toContain("base-uri 'none'");
  });

  it("allows eval only for the development runtime", () => {
    expect(contentSecurityPolicy("nonce", true)).toContain("'unsafe-eval'");
  });
});
