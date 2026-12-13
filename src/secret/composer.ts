import { ALLOWED_TTL_SECONDS, MAX_SECRET_PLAINTEXT_BYTES } from "./create-contract";
import { encryptSecret } from "./crypto";
import { buildShareLink } from "./share-link";

export const TTL_OPTIONS = [
  { label: "1 jam", seconds: ALLOWED_TTL_SECONDS[0] },
  { label: "6 jam", seconds: ALLOWED_TTL_SECONDS[1] },
  { label: "24 jam", seconds: ALLOWED_TTL_SECONDS[2] },
] as const;

export interface CreateShareLinkInput {
  origin: string;
  secret: string;
  ttlSeconds: number;
  password?: string;
}

export async function createShareLink({
  origin,
  secret,
  ttlSeconds,
  password,
}: CreateShareLinkInput): Promise<string> {
  if (secret.trim().length === 0) {
    throw new Error("Secret tidak boleh kosong.");
  }
  if (new TextEncoder().encode(secret).length > MAX_SECRET_PLAINTEXT_BYTES) {
    throw new Error("Secret tidak boleh lebih dari 16 KiB.");
  }
  const sealed =
    password !== undefined && password.length > 0
      ? await encryptSecret(secret, password)
      : await encryptSecret(secret);
  const res = await fetch(`${origin}/api/secrets`, {
    body: JSON.stringify({
      ciphertext: sealed.envelope.ciphertext,
      iv: sealed.envelope.iv,
      ttlSeconds,
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}.`);
  }
  const body = (await res.json()) as { id?: unknown };
  if (typeof body.id !== "string" || body.id.length === 0) {
    throw new Error("Respons server tidak valid.");
  }
  return buildShareLink({ id: body.id, key: sealed.key, origin });
}
