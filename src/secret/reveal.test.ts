import { describe, expect, it, vi, beforeAll, beforeEach } from "vitest";
import type { FragmentKey } from "./crypto";

vi.mock("./crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./crypto")>();
  return { ...actual, decryptSecret: vi.fn() };
});

import { decryptSecret, encryptSecret } from "./crypto";
import {
  RevealBurnedError,
  RevealExpiredError,
  RevealPasswordError,
  RevealPasswordRequiredError,
  revealSecret,
} from "./reveal";

const decryptMock = vi.mocked(decryptSecret);
const KEY = "A".repeat(43) as FragmentKey;

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    status,
  });
}

describe("revealSecret", () => {
  let protectedFixture: Awaited<ReturnType<typeof encryptSecret>>;

  beforeAll(async () => {
    protectedFixture = await encryptSecret(
      "db-prod-9f2k",
      "correct horse battery staple",
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    decryptMock.mockResolvedValue("db-prod-9f2k");
  });

  it("fetches the envelope exactly once and decrypts locally", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ ciphertext: "Y2k=", iv: "aXY=" }, 200),
    );
    vi.stubGlobal("fetch", fetchMock);
    const secret = await revealSecret({ id: "abc_123", key: KEY });
    expect(secret).toBe("db-prod-9f2k");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/secrets/abc_123", {
      cache: "no-store",
    });
    expect(decryptMock).toHaveBeenCalledWith(
      { ciphertext: "Y2k=", iv: "aXY=" },
      KEY,
    );
  });

  it("rejects an invalid id without touching the network", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, 200));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      revealSecret({ id: "bad!id", key: KEY }),
    ).rejects.toThrow(/link/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid fragment key without touching the network", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, 200));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      revealSecret({ id: "abc_123", key: "short" }),
    ).rejects.toThrow(/link/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws a burned error on a burned 410", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ error: "gone", reason: "burned" }, 410),
      ),
    );
    await expect(revealSecret({ id: "abc_123", key: KEY })).rejects.toThrow(
      RevealBurnedError,
    );
    expect(decryptMock).not.toHaveBeenCalled();
  });

  it("throws an expired error on an expired 410", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ error: "gone", reason: "expired" }, 410),
      ),
    );
    await expect(revealSecret({ id: "abc_123", key: KEY })).rejects.toThrow(
      RevealExpiredError,
    );
    expect(decryptMock).not.toHaveBeenCalled();
  });

  it("defaults a reason-less 410 to burned", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: "gone" }, 410)),
    );
    await expect(revealSecret({ id: "abc_123", key: KEY })).rejects.toThrow(
      RevealBurnedError,
    );
    expect(decryptMock).not.toHaveBeenCalled();
  });

  it("surfaces a server failure without decrypting", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    await expect(revealSecret({ id: "abc_123", key: KEY })).rejects.toThrow();
    expect(decryptMock).not.toHaveBeenCalled();
  });

  it("surfaces a network failure without decrypting", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    await expect(revealSecret({ id: "abc_123", key: KEY })).rejects.toThrow();
    expect(decryptMock).not.toHaveBeenCalled();
  });

  it("requires a password for a protected fragment before any network use", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      revealSecret({ id: "abc_123", key: protectedFixture.key }),
    ).rejects.toThrow(RevealPasswordRequiredError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(decryptMock).not.toHaveBeenCalled();
  });

  it("rejects a wrong password locally without burning the server envelope", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, 200));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      revealSecret({
        id: "abc_123",
        key: protectedFixture.key,
        password: "wrong password",
      }),
    ).rejects.toThrow(RevealPasswordError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(decryptMock).not.toHaveBeenCalled();
  });

  it("unwraps a correct password locally, then fetches and decrypts the envelope", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(protectedFixture.envelope, 200));
    vi.stubGlobal("fetch", fetchMock);

    const secret = await revealSecret({
      id: "abc_123",
      key: protectedFixture.key,
      password: "correct horse battery staple",
    });

    expect(secret).toBe("db-prod-9f2k");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/secrets/abc_123", {
      cache: "no-store",
    });
    expect(decryptMock).toHaveBeenCalledTimes(1);
    expect(decryptMock).toHaveBeenCalledWith(
      protectedFixture.envelope,
      expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    );
  });
});
