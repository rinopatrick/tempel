import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  parseFragmentKey,
  parseFragmentSecret,
  unwrapPasswordProtectedKey,
} from "./crypto";

describe("secret crypto", () => {
  it("roundtrips plaintext through encrypt and decrypt", async () => {
    const sealed = await encryptSecret("db-prod-9f2k");
    await expect(decryptSecret(sealed.envelope, sealed.key)).resolves.toBe(
      "db-prod-9f2k",
    );
  });

  it("fails to decrypt with the wrong key", async () => {
    const sealed = await encryptSecret("db-prod-9f2k");
    const other = await encryptSecret("other");
    await expect(decryptSecret(sealed.envelope, other.key)).rejects.toThrow();
  });

  it("keeps the key out of the stored envelope", async () => {
    const sealed = await encryptSecret("db-prod-9f2k");
    expect(sealed.envelope).not.toHaveProperty("key");
  });

  it("accepts a 43-char url-safe key and rejects the rest", () => {
    expect(parseFragmentKey("A".repeat(43))).not.toBeNull();
    expect(parseFragmentKey("aB-_9".repeat(8) + "abc")).not.toBeNull();
    expect(parseFragmentKey("short")).toBeNull();
    expect(parseFragmentKey("A".repeat(43) + "!")).toBeNull();
  });

  it("emits a fragment key that the fragment parser accepts", async () => {
    const sealed = await encryptSecret("db-prod-9f2k");
    expect(parseFragmentKey(sealed.key)).not.toBeNull();
    expect(sealed.envelope.ciphertext).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(sealed.envelope.iv).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("emits a fragment-safe key that parses back", async () => {
    const sealed = await encryptSecret("db-prod-9f2k");
    expect(sealed.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(parseFragmentKey(sealed.key)).toBe(sealed.key);
    await expect(decryptSecret(sealed.envelope, sealed.key)).resolves.toBe(
      "db-prod-9f2k",
    );
  });

  it("treats an empty password as no password", async () => {
    const sealed = await encryptSecret("db-prod-9f2k", "");
    expect(parseFragmentSecret(sealed.key)?.type).toBe("plain");
    await expect(decryptSecret(sealed.envelope, sealed.key)).resolves.toBe(
      "db-prod-9f2k",
    );
  });

  it("wraps the content key in the fragment when a password is set", async () => {
    const sealed = await encryptSecret("db-prod-9f2k", "correct horse 🔐 staple");
    const fragment = parseFragmentSecret(sealed.key);

    expect(parseFragmentKey(sealed.key)).toBeNull();
    expect(fragment?.type).toBe("password-protected");
    if (fragment?.type !== "password-protected") throw new Error("missing protection");
    expect(fragment.protection.salt).toHaveLength(16);
    expect(fragment.protection.wrapIv).toHaveLength(12);
    expect(fragment.protection.wrappedKey).toHaveLength(48);
    expect(Object.keys(sealed.envelope).sort()).toEqual(["ciphertext", "iv"]);

    const contentKey = await unwrapPasswordProtectedKey(
      fragment.protection,
      "correct horse 🔐 staple",
    );
    expect(contentKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(decryptSecret(sealed.envelope, contentKey)).resolves.toBe(
      "db-prod-9f2k",
    );
  });

  it("refuses to unwrap a password-protected key with the wrong password", async () => {
    const sealed = await encryptSecret("db-prod-9f2k", "correct horse battery staple");
    const fragment = parseFragmentSecret(sealed.key);
    if (fragment?.type !== "password-protected") throw new Error("missing protection");

    await expect(
      unwrapPasswordProtectedKey(fragment.protection, "wrong password"),
    ).rejects.toThrow();
  });

  it("uses fresh password-wrapping salt for identical plaintext and password", async () => {
    const first = await encryptSecret("db-prod-9f2k", "correct horse battery staple");
    const second = await encryptSecret("db-prod-9f2k", "correct horse battery staple");
    const firstFragment = parseFragmentSecret(first.key);
    const secondFragment = parseFragmentSecret(second.key);
    if (
      firstFragment?.type !== "password-protected" ||
      secondFragment?.type !== "password-protected"
    ) {
      throw new Error("missing protection");
    }

    expect(first.key).not.toBe(second.key);
    expect(firstFragment.protection.salt).not.toEqual(secondFragment.protection.salt);
  });

  it("rejects malformed password-protected fragments", () => {
    expect(parseFragmentSecret("A".repeat(103))).toBeNull();
    expect(parseFragmentSecret(`${"A".repeat(102)}!`)).toBeNull();
  });
});
