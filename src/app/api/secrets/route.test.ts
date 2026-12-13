import { describe, expect, it, vi, beforeEach } from "vitest";
import { resetRateLimits } from "@/secret/rate-limit";

const storeMock = vi.fn();
const revealMock = vi.fn();
const statusMock = vi.fn();

vi.mock("@/secret/vault", () => ({
  getSharedVault: () => ({
    store: storeMock,
    reveal: revealMock,
    status: statusMock,
  }),
}));

import { POST } from "./route";

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/secrets", {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
}

describe("POST /api/secrets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimits();
  });
  it("stores the envelope and returns a server-generated id", async () => {
    const res = await POST(jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }));
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    expect(typeof body.id).toBe("string");
    expect(body.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(body).not.toHaveProperty("key");
    expect(storeMock).toHaveBeenCalledWith(
      body.id,
      {
        ciphertext: "Y2k",
        iv: "AAAAAAAAAAAAAAAA",
      },
      undefined,
    );
  });

  it("rejects a key-bearing payload with 400 key-rejected", async () => {
    const res = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", key: "k" }),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "key-rejected" });
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects a plaintext-bearing payload with 400 key-rejected", async () => {
    const res = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", plaintext: "x" }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "key-rejected" });
    expect(storeMock).not.toHaveBeenCalled();
  });

  it.each([
    "password",
    "passwordHash",
    "passwordVerifier",
    "wrappedKey",
    "keySalt",
  ])("rejects password material field %s with 400 key-rejected", async (field) => {
    const res = await POST(
      jsonRequest({
        ciphertext: "Y2k",
        iv: "AAAAAAAAAAAAAAAA",
        [field]: "secret-material",
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "key-rejected" });
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects unknown envelope fields so unanticipated password material has no schema path", async () => {
    const res = await POST(
      jsonRequest({
        ciphertext: "Y2k",
        iv: "AAAAAAAAAAAAAAAA",
        passphrase: "secret-material",
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad-envelope" });
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects bad base64 with 400", async () => {
    const res = await POST(jsonRequest({ ciphertext: "!!!", iv: "AAAAAAAAAAAAAAAA" }));
    expect(res.status).toBe(400);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects standard base64 padding with 400", async () => {
    const res = await POST(jsonRequest({ ciphertext: "Y2k=", iv: "aXY=" }));
    expect(res.status).toBe(400);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects noncanonical base64url pad bits with 400", async () => {
    const res = await POST(jsonRequest({ ciphertext: "Y2l", iv: "AAAAAAAAAAAAAAAA" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad-envelope" });
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects an out-of-range ttl with 400", async () => {
    const res = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", ttlSeconds: 999999 }),
    );
    expect(res.status).toBe(400);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After on POST flood without store touch", async () => {
    for (let i = 0; i < 10; i += 1) {
      await POST(jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }));
    }
    const res = await POST(jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Retry-After")).not.toBeNull();
    expect(await res.json()).toEqual({ error: "rate-limited" });
    expect(storeMock).toHaveBeenCalledTimes(10);
  });

  it("accepts an allowlisted ttl and stores the derived expiry", async () => {
    const before = Date.now();
    const res = await POST(
      jsonRequest({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA", ttlSeconds: 21_600 }),
    );
    expect(res.status).toBe(201);
    expect(storeMock).toHaveBeenCalledTimes(1);
    const expiresAt = storeMock.mock.calls[0][2] as number;
    expect(expiresAt).toBeGreaterThanOrEqual(before + 21_600 * 1000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 21_600 * 1000);
  });
  it("rejects a non-JSON content type with 415 before parsing", async () => {
    const res = await POST(new Request("http://localhost/api/secrets", {
      body: JSON.stringify({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }),
      headers: { "content-type": "text/plain" },
      method: "POST",
    }));
    expect(res.status).toBe(415);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects an IV that is not exactly 12 bytes", async () => {
    const res = await POST(jsonRequest({ ciphertext: "Y2k", iv: "aXY" }));
    expect(res.status).toBe(400);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects an oversized ciphertext with 413", async () => {
    const res = await POST(jsonRequest({ ciphertext: "A".repeat(21_868), iv: "A".repeat(16) }));
    expect(res.status).toBe(413);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("stops reading an oversized streamed body at the create ceiling", async () => {
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(1024));
        if (pulls >= 100) controller.close();
      },
    });
    const res = await POST(new Request("http://localhost/api/secrets", {
      body: stream,
      duplex: "half",
      headers: { "content-type": "application/json" },
      method: "POST",
    } as RequestInit & { duplex: "half" }));
    expect(res.status).toBe(413);
    expect(pulls).toBeLessThan(40);
    expect(storeMock).not.toHaveBeenCalled();
  });

  it("rejects a merely json-prefixed content type with 415", async () => {
    const res = await POST(new Request("http://localhost/api/secrets", {
      body: JSON.stringify({ ciphertext: "Y2k", iv: "AAAAAAAAAAAAAAAA" }),
      headers: { "content-type": "application/jsonx" },
      method: "POST",
    }));
    expect(res.status).toBe(415);
    expect(storeMock).not.toHaveBeenCalled();
  });

});
