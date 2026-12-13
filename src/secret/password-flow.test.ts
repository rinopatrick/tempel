import { afterEach, describe, expect, it, vi } from "vitest";
import { createShareLink } from "./composer";
import { RevealPasswordError, revealSecret } from "./reveal";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    status,
  });
}

describe("password-protected zero-knowledge flow", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps password and key material out of the create POST and requires the password to reveal", async () => {
    const plaintext = "db-prod-9f2k";
    const password = "correct horse battery staple";
    const id = "a".repeat(22);
    let postedBody: Record<string, unknown> | null = null;
    let storedEnvelope: { ciphertext: string; iv: string } | null = null;
    let revealRequests = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "https://tempel.test/api/secrets" && init?.method === "POST") {
          postedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          storedEnvelope = {
            ciphertext: String(postedBody.ciphertext),
            iv: String(postedBody.iv),
          };
          return jsonResponse({ id }, 201);
        }
        if (url === `/api/secrets/${id}`) {
          revealRequests += 1;
          return jsonResponse(storedEnvelope);
        }
        throw new Error(`unexpected fetch: ${url}`);
      }),
    );

    const link = await createShareLink({
      origin: "https://tempel.test",
      secret: plaintext,
      ttlSeconds: 3600,
      password,
    });
    const url = new URL(link);
    const fragment = url.hash.slice(1);

    expect(url.pathname).toBe(`/s/${id}`);
    expect(fragment).toMatch(/^[A-Za-z0-9_-]{103}$/);
    expect(postedBody).not.toBeNull();
    expect(Object.keys(postedBody ?? {}).sort()).toEqual(["ciphertext", "iv", "ttlSeconds"]);
    expect(postedBody).not.toHaveProperty("password");
    expect(postedBody).not.toHaveProperty("passwordHash");
    expect(postedBody).not.toHaveProperty("passwordVerifier");
    expect(postedBody).not.toHaveProperty("wrappedKey");
    expect(postedBody).not.toHaveProperty("key");
    expect(postedBody).not.toHaveProperty("plaintext");

    await expect(
      revealSecret({ id, key: fragment, password: "wrong password" }),
    ).rejects.toThrow(RevealPasswordError);
    expect(revealRequests).toBe(0);

    await expect(revealSecret({ id, key: fragment, password })).resolves.toBe(plaintext);
    expect(revealRequests).toBe(1);
  });
});
