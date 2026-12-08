import { checkRateLimit, clientIp } from "@/secret/rate-limit";
import { getSharedVault, VaultUnavailableError } from "@/secret/vault";
import { noStoreJson } from "./no-store-json";

const TTL_ALLOWLIST = [3_600, 21_600, 86_400];
const MAX_SECRET_PLAINTEXT_BYTES = 16 * 1024;
const AES_GCM_TAG_BYTES = 16;
const MAX_CIPHERTEXT_BYTES = MAX_SECRET_PLAINTEXT_BYTES + AES_GCM_TAG_BYTES;
const MAX_CIPHERTEXT_BASE64URL_CHARS = 21_867;
const MAX_CREATE_BODY_BYTES = 32 * 1024;

function base64UrlBytes(value: unknown): number | null {
  if (typeof value !== "string" || value.length === 0) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) return null;
  let base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = base64.length % 4;
  if (padding > 0) base64 += "=".repeat(4 - padding);
  try {
    return atob(base64).length;
  } catch {
    return null;
  }
}


async function readBoundedBody(request: Request): Promise<{ text: string } | { tooLarge: true }> {
  if (request.body === null) return { text: "" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_CREATE_BODY_BYTES) {
      await reader.cancel();
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder().decode(bytes) };
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function POST(request: Request) {
  const limited = checkRateLimit(clientIp(request), "post-secret");
  if (!limited.allowed) {
    return noStoreJson(
      { error: "rate-limited" },
      {
        headers: { "Retry-After": String(limited.retryAfterSeconds) },
        status: 429,
      },
    );
  }
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  const mediaType = contentType.split(";", 1)[0].trim();
  if (mediaType !== "application/json") {
    return noStoreJson({ error: "unsupported-media-type" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_CREATE_BODY_BYTES) {
    return noStoreJson({ error: "payload-too-large" }, { status: 413 });
  }
  let body: unknown;
  try {
    const bounded = await readBoundedBody(request);
    if ("tooLarge" in bounded) {
      return noStoreJson({ error: "payload-too-large" }, { status: 413 });
    }
    body = JSON.parse(bounded.text);
  } catch {
    return noStoreJson({ error: "bad-envelope" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null) {
    return noStoreJson({ error: "bad-envelope" }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  if ("key" in record || "plaintext" in record) {
    return noStoreJson({ error: "key-rejected" }, { status: 400 });
  }
  const { ciphertext, iv, ttlSeconds } = record;
  const ciphertextBytes = base64UrlBytes(ciphertext);
  const ivBytes = base64UrlBytes(iv);
  if (typeof ciphertext === "string" && ciphertext.length > MAX_CIPHERTEXT_BASE64URL_CHARS) {
    return noStoreJson({ error: "payload-too-large" }, { status: 413 });
  }
  if (
    ciphertextBytes === null ||
    ciphertextBytes > MAX_CIPHERTEXT_BYTES ||
    ivBytes !== 12
  ) {
    return noStoreJson({ error: "bad-envelope" }, { status: 400 });
  }
  let expiresAt: number | undefined;
  if (ttlSeconds !== undefined) {
    if (
      typeof ttlSeconds !== "number" ||
      !Number.isInteger(ttlSeconds) ||
      !TTL_ALLOWLIST.includes(ttlSeconds)
    ) {
      return noStoreJson({ error: "bad-ttl" }, { status: 400 });
    }
    expiresAt = Date.now() + ttlSeconds * 1000;
  }
  const id = newId();
  try {
    getSharedVault().store(
      id,
      { ciphertext: ciphertext as string, iv: iv as string },
      expiresAt,
    );
  } catch (error) {
    if (!(error instanceof VaultUnavailableError)) throw error;
    return noStoreJson({ error: "store-unavailable" }, { status: 503 });
  }
  return noStoreJson({ id }, { status: 201 });
}
