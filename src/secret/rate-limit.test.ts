import { describe, expect, it, beforeEach } from "vitest";
import {
  RATE_LIMIT_GET_PER_MINUTE,
  RATE_LIMIT_POST_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
  bucketCount,
  checkRateLimit,
  rateLimitIdentity,
  resetRateLimits,
} from "./rate-limit";

describe("rate limit", () => {
  beforeEach(() => {
    resetRateLimits();
  });

  it("allows POST inside the budget", () => {
    for (let i = 0; i < RATE_LIMIT_POST_PER_MINUTE; i += 1) {
      expect(checkRateLimit("1.1.1.1", "post-secret").allowed).toBe(true);
    }
  });

  it("rejects the 11th POST with a retry hint", () => {
    for (let i = 0; i < RATE_LIMIT_POST_PER_MINUTE; i += 1) {
      checkRateLimit("1.1.1.1", "post-secret");
    }
    const limited = checkRateLimit("1.1.1.1", "post-secret");
    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("rejects the 61st GET with a retry hint", () => {
    for (let i = 0; i < RATE_LIMIT_GET_PER_MINUTE; i += 1) {
      checkRateLimit("2.2.2.2", "get-secret");
    }
    const limited = checkRateLimit("2.2.2.2", "get-secret");
    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("scopes buckets per IP and per endpoint", () => {
    for (let i = 0; i < RATE_LIMIT_POST_PER_MINUTE; i += 1) {
      checkRateLimit("3.3.3.3", "post-secret");
    }
    expect(checkRateLimit("3.3.3.3", "post-secret").allowed).toBe(false);
    expect(checkRateLimit("4.4.4.4", "post-secret").allowed).toBe(true);
    expect(checkRateLimit("3.3.3.3", "get-secret").allowed).toBe(true);
  });

  it("re-allows traffic after the window slides past", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < RATE_LIMIT_POST_PER_MINUTE; i += 1) {
      expect(checkRateLimit("9.9.9.9", "post-secret", t0).allowed).toBe(true);
    }
    expect(checkRateLimit("9.9.9.9", "post-secret", t0).allowed).toBe(false);
    expect(
      checkRateLimit("9.9.9.9", "post-secret", t0 + RATE_LIMIT_WINDOW_MS + 1)
        .allowed,
    ).toBe(true);
  });

  it("evicts buckets of idle IPs once the window passes", () => {
    const t0 = 2_000_000;
    for (let i = 0; i < 50; i += 1) {
      checkRateLimit(`10.0.0.${i}`, "get-secret", t0);
    }
    expect(bucketCount()).toBe(50);
    checkRateLimit("10.0.1.1", "post-secret", t0 + RATE_LIMIT_WINDOW_MS + 1);
    expect(bucketCount()).toBe(1);
  });

  it("keeps buckets that still have hits inside the window", () => {
    const t0 = 4_000_000;
    checkRateLimit("8.8.8.8", "post-secret", t0);
    checkRateLimit("8.8.4.4", "post-secret", t0 + RATE_LIMIT_WINDOW_MS / 2);
    checkRateLimit("1.0.0.1", "get-secret", t0 + RATE_LIMIT_WINDOW_MS + 1);
    expect(bucketCount()).toBe(2);
  });

  it("keeps a bucket with live hits after the clock steps back", () => {
    const t0 = 5_000_000;
    checkRateLimit("6.6.6.6", "post-secret", t0);
    checkRateLimit("6.6.6.6", "post-secret", t0 - 1_000);
    checkRateLimit(
      "1.0.0.2",
      "get-secret",
      t0 - 1_000 + RATE_LIMIT_WINDOW_MS + 1,
    );
    expect(bucketCount()).toBe(2);
  });

  it("does not shorten the window when the clock steps back", () => {
    const t0 = 6_000_000;
    const behind = t0 - 30_000;
    checkRateLimit("1.0.0.3", "get-secret", t0);
    for (let i = 0; i < RATE_LIMIT_POST_PER_MINUTE; i += 1) {
      checkRateLimit("6.6.6.7", "post-secret", behind);
    }
    expect(
      checkRateLimit(
        "6.6.6.7",
        "post-secret",
        behind + RATE_LIMIT_WINDOW_MS + 1,
      ).allowed,
    ).toBe(false);
    checkRateLimit("1.0.0.4", "get-secret", t0 + RATE_LIMIT_WINDOW_MS + 1);
    expect(bucketCount()).toBe(1);
  });

  it("prefers the first forwarded address", () => {
    const req = new Request("http://localhost/api/secrets", {
      headers: { "x-forwarded-for": "5.5.5.5, 6.6.6.6" },
    });
    expect(rateLimitIdentity(req)).toBe("5.5.5.5");
  });

  it("ignores CF-Connecting-IP when the trusted chain exists", () => {
    const req = new Request("http://localhost/api/secrets", {
      headers: {
        "cf-connecting-ip": "1.2.3.4",
        "x-forwarded-for": "9.9.9.9, 5.5.5.5",
      },
    });
    expect(rateLimitIdentity(req)).toBe("9.9.9.9");
  });

  it("ignores a Vercel header when the trusted chain exists", () => {
    const req = new Request("http://localhost/api/secrets", {
      headers: {
        "x-vercel-forwarded-for": "1.2.3.4",
        "x-forwarded-for": "9.9.9.9, 10.0.0.1",
      },
    });
    expect(rateLimitIdentity(req)).toBe("9.9.9.9");
  });
  it("trusts only the proxy-owned forwarded header", () => {
    const req = new Request("http://localhost/api/secrets", {
      headers: {
        "cf-connecting-ip": "1.2.3.4",
        "x-real-ip": "2.3.4.5",
        "x-vercel-forwarded-for": "3.4.5.6",
        "x-forwarded-for": "5.5.5.5, 6.6.6.6",
      },
    });
    expect(rateLimitIdentity(req)).toBe("5.5.5.5");
  });

  it("shares one unknown bucket when the trusted header is absent", () => {
    const req = new Request("http://localhost/api/secrets", {
      headers: { "cf-connecting-ip": "1.2.3.4" },
    });
    expect(rateLimitIdentity(req)).toBe("unknown");
  });

  it("buckets IPv6 addresses by /64", () => {
    const a = new Request("http://localhost/api/secrets", {
      headers: { "x-forwarded-for": "2001:db8:abcd:1234:1:2:3:4" },
    });
    const b = new Request("http://localhost/api/secrets", {
      headers: { "x-forwarded-for": "2001:db8:abcd:1234:ffff:ffff:ffff:ffff" },
    });
    expect(rateLimitIdentity(a)).toBe("2001:db8:abcd:1234::/64");
    expect(rateLimitIdentity(b)).toBe(rateLimitIdentity(a));
  });

  it("canonicalizes equivalent IPv6 spellings into the same /64 bucket", () => {
    const compressed = new Request("http://localhost/api/secrets", {
      headers: { "x-forwarded-for": "2001:db8:abcd:1234::1" },
    });
    const padded = new Request("http://localhost/api/secrets", {
      headers: { "x-forwarded-for": "2001:0db8:abcd:1234:0000:0000:0000:0001" },
    });
    expect(rateLimitIdentity(padded)).toBe(rateLimitIdentity(compressed));
  });

});
