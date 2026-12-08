export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function normalizeBase64Url(base64url: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(base64url) || base64url.length % 4 === 1) return null;
  let base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const padding = base64.length % 4;
  if (padding > 0) base64 += "=".repeat(4 - padding);
  try {
    atob(base64);
    return base64;
  } catch {
    return null;
  }
}

export function base64UrlByteLength(value: unknown): number | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const base64 = normalizeBase64Url(value);
  return base64 === null ? null : atob(base64).length;
}

export function decodeCanonicalBase64Url(value: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof value !== "string" || value.length === 0) return null;
  if (normalizeBase64Url(value) === null) return null;
  const bytes = base64UrlToBytes(value);
  return bytesToBase64Url(bytes) === value ? bytes : null;
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function base64UrlToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = normalizeBase64Url(base64url);
  if (base64 === null) throw new Error("bad base64url encoding");
  return base64ToBytes(base64);
}
