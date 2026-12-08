// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/secrets/route";
import { GET } from "@/app/api/secrets/[id]/route";
import { resetRateLimits } from "@/secret/rate-limit";
import { resetSharedVault } from "@/secret/vault";

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/secrets", {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
}

describe("routes against the persistent store", () => {
  let dbDirectory: string;

  beforeEach(() => {
    dbDirectory = mkdtempSync(join(tmpdir(), "tempel-route-"));
    vi.stubEnv("TEMPEL_DB_PATH", join(dbDirectory, "secrets.db"));
    vi.stubEnv("TEMPEL_STORE", undefined);
    resetSharedVault();
    resetRateLimits();
  });

  afterEach(() => {
    resetSharedVault();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(dbDirectory, { recursive: true, force: true });
  });

  it("returns 503 on create when the production File Vault cannot open", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TEMPEL_DB_PATH", dbDirectory);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await POST(jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }));

    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "store-unavailable" });
  });

  it("returns 503 on reveal when the production File Vault cannot open", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TEMPEL_DB_PATH", dbDirectory);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const id = "a".repeat(22);

    const res = await GET(new Request(`http://localhost/api/secrets/${id}`), {
      params: Promise.resolve({ id }),
    });

    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "store-unavailable" });
  });

  it("POST 201 then reveal 200 then 410 burned across shared instances", async () => {
    const created = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", ttlSeconds: 3_600 }),
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    // Simulate restart: drop the cached vault, same file underneath.
    resetSharedVault();
    const first = await GET(new Request(`http://localhost/api/secrets/${id}`), {
      params: Promise.resolve({ id }),
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" });

    resetSharedVault();
    const second = await GET(
      new Request(`http://localhost/api/secrets/${id}`),
      { params: Promise.resolve({ id }) },
    );
    expect(second.status).toBe(410);
    expect(await second.json()).toEqual({ error: "gone", reason: "burned" });
  });

  it("burns an expired entry on reveal against the persistent store", async () => {
    const realNow = Date.now;
    try {
      // POST at T0 with the shortest allowlisted TTL, then advance past
      // it: proves the POST-computed expires_at actually lapses, and the
      // reveal path itself lazy-burns (no sweeper, no status call first).
      (Date as unknown as { now: () => number }).now = () => realNow();
      const created = await POST(
        jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", ttlSeconds: 3_600 }),
      );
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      (Date as unknown as { now: () => number }).now =
        () => realNow() + 3_601 * 1000;

      resetSharedVault();
      const res = await GET(
        new Request(`http://localhost/api/secrets/${id}`),
        { params: Promise.resolve({ id }) },
      );
      expect(res.status).toBe(410);
      expect(await res.json()).toEqual({ error: "gone", reason: "expired" });
    } finally {
      (Date as unknown as { now: () => number }).now = realNow;
      resetSharedVault();
    }
  });

  it("returns 404 for an id that was never stored", async () => {
    const id = "a".repeat(22);
    const res = await GET(new Request(`http://localhost/api/secrets/${id}`), {
      params: Promise.resolve({ id }),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "unknown" });
  });

  it("wins once end to end: first reveal 200, second 410 burned, unknown 404", async () => {
    const created = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", ttlSeconds: 3_600 }),
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const first = await GET(new Request(`http://localhost/api/secrets/${id}`), {
      params: Promise.resolve({ id }),
    });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" });

    const second = await GET(
      new Request(`http://localhost/api/secrets/${id}`),
      { params: Promise.resolve({ id }) },
    );
    expect(second.status).toBe(410);
    expect(await second.json()).toEqual({ error: "gone", reason: "burned" });

    const foreign = `f${"o".repeat(21)}`;
    const unknown = await GET(
      new Request(`http://localhost/api/secrets/${foreign}`),
      { params: Promise.resolve({ id: foreign }) },
    );
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({
      error: "unknown",
    });
  });

  it("replies 410 for a retained tombstone and 404 after a new store purges it", async () => {
    const created = await POST(jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }));
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const get = () => GET(new Request(`http://localhost/api/secrets/${id}`), {
      params: Promise.resolve({ id }),
    });
    const burnedAt = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(burnedAt);
    try {
      expect((await get()).status).toBe(200);
      clock.mockReturnValue(burnedAt + sevenDaysMs - 1);
      const retained = await get();
      expect(retained.status).toBe(410);
      expect(await retained.json()).toEqual({ error: "gone", reason: "burned" });

      clock.mockReturnValue(burnedAt + sevenDaysMs);
      const next = await POST(jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }));
      expect(next.status).toBe(201);
      const purged = await get();
      expect(purged.status).toBe(404);
      expect(purged.headers.get("Cache-Control")).toBe("no-store");
      expect(await purged.json()).toEqual({ error: "unknown" });
    } finally {
      clock.mockRestore();
    }
  });

  it("concurrent reveals yield one winner with losers burned", async () => {
    const created = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", ttlSeconds: 3_600 }),
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const RACERS = 8;
    const attempts = await Promise.all(
      Array.from({ length: RACERS }, () =>
        GET(new Request(`http://localhost/api/secrets/${id}`), {
          params: Promise.resolve({ id }),
        }),
      ),
    );
    const winners = attempts.filter((res) => res.status === 200);
    expect(winners).toHaveLength(1);
    expect(await winners[0].json()).toEqual({
      ciphertext: "Y2k",
      iv: "AAAAAAAAAAAAAAAA",
    });
    for (const loser of attempts.filter((res) => res.status !== 200)) {
      expect(loser.status).toBe(410);
      expect(await loser.json()).toEqual({ error: "gone", reason: "burned" });
    }
  });

  it("returns 404 for a bad id without touching the store", async () => {
    const res = await GET(new Request("http://localhost/api/secrets/bad!id"), {
      params: Promise.resolve({ id: "bad!id" }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects a key-bearing envelope with 400 key-rejected", async () => {
    const res = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", key: "k" }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "key-rejected" });
  });
});
