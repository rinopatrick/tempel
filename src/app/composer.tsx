"use client";

import { useState } from "react";
import { createShareLink, TTL_OPTIONS } from "@/secret/composer";
import { useCopyFeedback } from "./use-copy-feedback";

const COPY_FAILED = "Penyalinan gagal. Salin link secara manual.";

export default function Composer() {
  const [secret, setSecret] = useState("");
  const [password, setPassword] = useState("");
  const [ttlSeconds, setTtlSeconds] = useState<number>(TTL_OPTIONS[0].seconds);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const copyFeedback = useCopyFeedback();

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    copyFeedback.reset();
    try {
      const shareLink = await createShareLink({
        origin: window.location.origin,
        secret,
        ttlSeconds,
        ...(password.length > 0 ? { password } : {}),
      });
      setLink(shareLink);
      setSecret("");
      setPassword("");
    } catch (err) {
      setLink(null);
      setError(
        err instanceof Error ? `Gagal membuat link: ${err.message}` : "Gagal membuat link.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onCopy() {
    if (link === null) return;
    if (await copyFeedback.copy(link)) {
      setError((current) => (current === COPY_FAILED ? null : current));
    } else {
      setError(COPY_FAILED);
    }
  }

  return (
    <section aria-label="Composer" className="w-full bg-[var(--tempel-paper)] p-8">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <label htmlFor="tempel-secret" className="sr-only">
          Secret
        </label>
        <textarea
          id="tempel-secret"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          placeholder="Tempel password atau API key di sini"
          rows={4}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          className="w-full bg-transparent font-mono text-[13px] text-[var(--tempel-ink)] placeholder:text-[var(--tempel-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
        />
        <div className="flex flex-col gap-2">
          <label htmlFor="tempel-secret-password" className="font-mono text-[13px] text-[var(--tempel-muted)]">
            Password tambahan (opsional)
          </label>
          <input
            id="tempel-secret-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Kosongkan jika tidak perlu password"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            className="w-full bg-[var(--tempel-white)] px-3 py-2 font-mono text-[13px] text-[var(--tempel-ink)] placeholder:text-[var(--tempel-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
          />
          <p className="font-mono text-[13px] text-[var(--tempel-muted)]">
            Password tidak pernah dikirim ke server. Kirim lewat kanal terpisah.
            Gunakan password kuat: siapa pun yang memiliki link bisa menguji
            tebakan offline tanpa membakar link.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="tempel-ttl" className="sr-only">
            Kedaluwarsa
          </label>
          <select
            id="tempel-ttl"
            value={ttlSeconds}
            onChange={(event) => setTtlSeconds(Number(event.target.value))}
            className="bg-[var(--tempel-white)] px-3 py-2 font-mono text-[13px] text-[var(--tempel-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
          >
            {TTL_OPTIONS.map((option) => (
              <option key={option.seconds} value={option.seconds}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy || secret.trim().length === 0}
            className="bg-[var(--tempel-ink)] px-4 py-3 text-[15px] font-bold text-[var(--tempel-white)] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
          >
            {busy ? "Membuat…" : "Buat link rahasia"}
          </button>
        </div>
        <p className="font-mono text-[13px] text-[var(--tempel-muted)]">
          burn-after-read | kedaluwarsa {TTL_OPTIONS.find((o) => o.seconds === ttlSeconds)?.label} |
          buka 1x
        </p>
      </form>
      {error !== null && (
        <p role="alert" className="mt-4 text-[15px] text-[var(--tempel-ink)]">
          {error}
        </p>
      )}
      {link !== null && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="break-all font-mono text-[13px] text-[var(--tempel-ink)]">{link}</p>
          <button
            type="button"
            onClick={onCopy}
            className="w-fit bg-[var(--tempel-ink)] px-4 py-2 text-[13px] font-bold text-[var(--tempel-white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
          >
            {copyFeedback.copied ? "Tersalin" : "Salin link"}
          </button>
        </div>
      )}
    </section>
  );
}
