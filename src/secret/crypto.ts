import { base64UrlToBytes, bytesToBase64Url, decodeCanonicalBase64Url } from "./base64";

export interface StoredEnvelope {
  ciphertext: string;
  iv: string;
}

export type FragmentKey = string & { readonly brand: unique symbol };

export function parseFragmentKey(raw: string): FragmentKey | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  return raw as FragmentKey;
}

export const PASSWORD_KDF_ITERATIONS = 600_000;
export const PASSWORD_FRAGMENT_VERSION = 1;
const PASSWORD_SALT_BYTES = 16;
const PASSWORD_WRAP_IV_BYTES = 12;
const CONTENT_KEY_BYTES = 32;
const AES_GCM_TAG_BYTES = 16;
const WRAPPED_CONTENT_KEY_BYTES = CONTENT_KEY_BYTES + AES_GCM_TAG_BYTES;
const PASSWORD_FRAGMENT_BYTES =
  1 + PASSWORD_SALT_BYTES + PASSWORD_WRAP_IV_BYTES + WRAPPED_CONTENT_KEY_BYTES;
const PASSWORD_WRAP_AUTHENTICATION = new Uint8Array([PASSWORD_FRAGMENT_VERSION]);

export interface PasswordProtectedFragment {
  version: typeof PASSWORD_FRAGMENT_VERSION;
  salt: Uint8Array<ArrayBuffer>;
  wrapIv: Uint8Array<ArrayBuffer>;
  wrappedKey: Uint8Array<ArrayBuffer>;
}

export type ParsedFragment =
  | { type: "plain"; key: FragmentKey }
  | { type: "password-protected"; protection: PasswordProtectedFragment };

export function parsePasswordProtectedFragment(
  raw: string,
): PasswordProtectedFragment | null {
  const bytes = decodeCanonicalBase64Url(raw);
  if (
    bytes === null ||
    bytes.length !== PASSWORD_FRAGMENT_BYTES ||
    bytes[0] !== PASSWORD_FRAGMENT_VERSION
  ) {
    return null;
  }
  const saltEnd = 1 + PASSWORD_SALT_BYTES;
  const wrapIvEnd = saltEnd + PASSWORD_WRAP_IV_BYTES;
  return {
    version: PASSWORD_FRAGMENT_VERSION,
    salt: bytes.slice(1, saltEnd),
    wrapIv: bytes.slice(saltEnd, wrapIvEnd),
    wrappedKey: bytes.slice(wrapIvEnd),
  };
}

export function parseFragmentSecret(raw: string): ParsedFragment | null {
  const plainKey = parseFragmentKey(raw);
  if (plainKey !== null) return { type: "plain", key: plainKey };
  const protection = parsePasswordProtectedFragment(raw);
  if (protection !== null) return { type: "password-protected", protection };
  return null;
}

export interface SealedSecret {
  envelope: StoredEnvelope;
  key: FragmentKey;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function derivePasswordWrapKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      hash: "SHA-256",
      iterations: PASSWORD_KDF_ITERATIONS,
      name: "PBKDF2",
      salt,
    },
    passwordKey,
    { length: 256, name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function wrapContentKey(
  contentKey: Uint8Array<ArrayBuffer>,
  password: string,
): Promise<FragmentKey> {
  const salt = crypto.getRandomValues(new Uint8Array(PASSWORD_SALT_BYTES));
  const wrapIv = crypto.getRandomValues(new Uint8Array(PASSWORD_WRAP_IV_BYTES));
  const passwordWrapKey = await derivePasswordWrapKey(password, salt);
  const wrappedKey = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        additionalData: PASSWORD_WRAP_AUTHENTICATION,
        iv: wrapIv,
        name: "AES-GCM",
      },
      passwordWrapKey,
      contentKey,
    ),
  );
  const fragment = new Uint8Array(PASSWORD_FRAGMENT_BYTES);
  fragment[0] = PASSWORD_FRAGMENT_VERSION;
  fragment.set(salt, 1);
  fragment.set(wrapIv, 1 + PASSWORD_SALT_BYTES);
  fragment.set(wrappedKey, 1 + PASSWORD_SALT_BYTES + PASSWORD_WRAP_IV_BYTES);
  return bytesToBase64Url(fragment) as FragmentKey;
}

export async function unwrapPasswordProtectedKey(
  protection: PasswordProtectedFragment,
  password: string,
): Promise<FragmentKey> {
  const passwordWrapKey = await derivePasswordWrapKey(password, protection.salt);
  const contentKey = new Uint8Array(
    await crypto.subtle.decrypt(
      {
        additionalData: PASSWORD_WRAP_AUTHENTICATION,
        iv: protection.wrapIv,
        name: "AES-GCM",
      },
      passwordWrapKey,
      protection.wrappedKey,
    ),
  );
  const fragmentKey = bytesToBase64Url(contentKey) as FragmentKey;
  contentKey.fill(0);
  return fragmentKey;
}

export async function encryptSecret(
  plaintext: string,
  password?: string,
): Promise<SealedSecret> {
  const key = await crypto.subtle.generateKey(
    { length: 256, name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ iv, name: "AES-GCM" }, key, encoder.encode(plaintext)),
  );
  const exported = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  let fragmentKey: FragmentKey;
  if (password === undefined || password.length === 0) {
    fragmentKey = bytesToBase64Url(exported) as FragmentKey;
  } else {
    fragmentKey = await wrapContentKey(exported, password);
    exported.fill(0);
  }
  return {
    envelope: {
      ciphertext: bytesToBase64Url(ciphertext),
      iv: bytesToBase64Url(iv),
    },
    key: fragmentKey,
  };
}

export async function decryptSecret(
  envelope: StoredEnvelope,
  key: FragmentKey,
): Promise<string> {
  const imported = await crypto.subtle.importKey(
    "raw",
    base64UrlToBytes(key),
    { length: 256, name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const plaintext = await crypto.subtle.decrypt(
    { iv: base64UrlToBytes(envelope.iv), name: "AES-GCM" },
    imported,
    base64UrlToBytes(envelope.ciphertext),
  );
  return decoder.decode(plaintext);
}
