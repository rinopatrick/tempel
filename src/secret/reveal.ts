import {
  decryptSecret,
  parseFragmentSecret,
  unwrapPasswordProtectedKey,
  type FragmentKey,
  type StoredEnvelope,
} from "./crypto";

export interface RevealSecretInput {
  id: string;
  key: string;
  password?: string;
}

export class RevealNetworkError extends Error {
  constructor(message = "Gagal membuka link. Coba lagi.") {
    super(message);
    this.name = "RevealNetworkError";
  }
}

export class RevealBurnedError extends Error {
  constructor(message = "Link sudah hangus karena pernah dibuka.") {
    super(message);
    this.name = "RevealBurnedError";
  }
}

export class RevealExpiredError extends Error {
  constructor(message = "Link kedaluwarsa.") {
    super(message);
    this.name = "RevealExpiredError";
  }
}

export class RevealUnavailableError extends Error {
  constructor(message = "Link tidak tersedia.") {
    super(message);
    this.name = "RevealUnavailableError";
  }
}

export class RevealPasswordRequiredError extends Error {
  constructor(message = "Password wajib diisi.") {
    super(message);
    this.name = "RevealPasswordRequiredError";
  }
}

export class RevealPasswordError extends Error {
  constructor(message = "Password salah atau link tidak valid.") {
    super(message);
    this.name = "RevealPasswordError";
  }
}

function validId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

export function fragmentRequiresPassword(fragment: string): boolean {
  return parseFragmentSecret(fragment)?.type === "password-protected";
}

export async function revealSecret({
  id,
  key,
  password,
}: RevealSecretInput): Promise<string> {
  const fragment = parseFragmentSecret(key);
  if (!validId(id) || fragment === null) {
    throw new Error("Link tidak valid.");
  }
  let encryptionKey: FragmentKey;
  if (fragment.type === "password-protected") {
    if (password === undefined || password.length === 0) {
      throw new RevealPasswordRequiredError();
    }
    try {
      encryptionKey = await unwrapPasswordProtectedKey(fragment.protection, password);
    } catch {
      throw new RevealPasswordError();
    }
  } else {
    encryptionKey = fragment.key;
  }
  let res: Response;
  try {
    res = await fetch(`/api/secrets/${id}`, { cache: "no-store" });
  } catch {
    throw new RevealNetworkError();
  }
  if (res.status === 404) throw new RevealUnavailableError();
  if (res.status === 410) {
    const body = (await res.json().catch(() => null)) as {
      reason?: unknown;
    } | null;
    if (body?.reason === "expired") throw new RevealExpiredError();
    throw new RevealBurnedError();
  }
  if (!res.ok) {
    throw new Error(`Gagal membuka link (HTTP ${res.status}).`);
  }
  const body = (await res.json()) as Partial<StoredEnvelope>;
  if (typeof body.ciphertext !== "string" || typeof body.iv !== "string") {
    throw new Error("Respons server tidak valid.");
  }
  return decryptSecret(
    { ciphertext: body.ciphertext, iv: body.iv },
    encryptionKey,
  );
}
