"use client";

import { useRef, useState } from "react";
import {
  RevealBurnedError,
  RevealExpiredError,
  revealSecret,
  RevealNetworkError,
  RevealUnavailableError,
} from "@/secret/reveal";

export type RevealState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; secret: string }
  | { status: "burned" }
  | { status: "expired" }
  | { status: "unavailable" }
  | { status: "failed"; message: string; retry?: boolean };

function fragmentKey(): string {
  return window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : "";
}

export function RevealView({ id }: { id: string }) {
  const attemptedRef = useRef(false);
  const [secretCopied, setSecretCopied] = useState(false);
  const [secretCopyFailed, setSecretCopyFailed] = useState(false);
  const [state, setState] = useState<RevealState>(() => {
    if (typeof window !== "undefined" && fragmentKey().length === 0) {
      return { status: "failed", message: "Link tidak valid." };
    }
    return { status: "idle" };
  });

  async function onCopySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      setSecretCopied(true);
      setSecretCopyFailed(false);
    } catch {
      setSecretCopied(false);
      setSecretCopyFailed(true);
    }
  }

  async function onReveal() {
    if (state.status === "loading" || state.status === "done") return;
    if (attemptedRef.current) return;
    attemptedRef.current = true;
    setState({ status: "loading" });
    try {
      const secret = await revealSecret({ id, key: fragmentKey() });
      setState({ status: "done", secret });
    } catch (err) {
      if (err instanceof RevealNetworkError) {
        attemptedRef.current = false;
      }
      if (err instanceof RevealBurnedError) {
        setState({ status: "burned" });
        return;
      }
      if (err instanceof RevealExpiredError) {
        setState({ status: "expired" });
        return;
      }
      if (err instanceof RevealUnavailableError) {
        setState({ status: "unavailable" });
        return;
      }
      setState({
        status: "failed",
        message: err instanceof Error ? err.message : "Gagal membuka link.",
        retry: err instanceof RevealNetworkError,
      });
    }
  }

  if (state.status === "done") {
    return (
      <section aria-label="Hasil" className="flex w-full min-w-0 flex-col gap-6 overflow-x-clip">
        <p className="text-[13px] font-bold text-[var(--tempel-signal)]">LINK HANGUS</p>
        <h1 className="text-[40px] font-bold text-[var(--tempel-ink)] md:text-[56px]">
          Rahasia terbuka. Link sudah hangus.
        </h1>
        <p role="alert" className="sr-only">
          Status: rahasia ditampilkan sekali, link hangus.
        </p>
        <div className="flex w-full flex-col gap-4 bg-[var(--tempel-paper)] p-8">
          <p className="break-all whitespace-pre-wrap font-mono text-[15px] text-[var(--tempel-ink)]">
            {state.secret}
          </p>
          <p className="text-[13px] text-[var(--tempel-muted)]">
            Didekripsi lokal. Salin sekarang.
          </p>
          <button
            type="button"
            onClick={() => void onCopySecret(state.secret)}
            className="w-fit bg-[var(--tempel-ink)] px-4 py-2 text-[13px] font-bold text-[var(--tempel-white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
          >
            {secretCopied ? "Tersalin" : "Salin rahasia"}
          </button>
          {secretCopyFailed ? (
            <p role="alert" className="text-[13px] text-[var(--tempel-warn)]">
              Penyalinan gagal. Salin rahasia secara manual.
            </p>
          ) : null}
        </div>
      </section>
    );
  }

  if (state.status === "burned") {
    return (
      <section aria-label="Hangus" className="flex w-full min-w-0 flex-col gap-6 overflow-x-clip">
        <p className="text-[13px] font-bold text-[var(--tempel-warn)]">LINK HANGUS</p>
        <h1 className="text-[40px] font-bold text-[var(--tempel-ink)] md:text-[56px]">
          Link sudah hangus.
        </h1>
        <p role="alert" className="sr-only">
          Status: link hangus, rahasia sudah dihapus.
        </p>
        <p className="text-[17px] text-[var(--tempel-muted)]">
          Link ini pernah dibuka. Rahasia dihapus saat itu juga.
        </p>
      </section>
    );
  }

  if (state.status === "expired" || state.status === "unavailable") {
    const expired = state.status === "expired";
    return (
      <section aria-label={expired ? "Kedaluwarsa" : "Tidak tersedia"} className="flex w-full min-w-0 flex-col gap-6 overflow-x-clip">
        <p className="text-[13px] font-bold text-[var(--tempel-warn)]">
          {expired ? "LINK KEDALUWARSA" : "LINK TIDAK TERSEDIA"}
        </p>
        <h1 className="text-[40px] font-bold text-[var(--tempel-ink)] md:text-[56px]">
          {expired ? "Link kedaluwarsa." : "Link tidak tersedia."}
        </h1>
        <p role="alert" className="sr-only">
          {expired ? "Status: link kedaluwarsa, minta link baru." : "Status: link tidak tersedia, minta link baru."}
        </p>
        <p className="text-[17px] text-[var(--tempel-muted)]">
          {expired ? "Link ini lewat batas waktu. " : ""}Minta pengirim buat link baru.
        </p>
      </section>
    );
  }

  if (state.status === "failed") {
    return (
      <section aria-label="Gagal" className="flex w-full min-w-0 flex-col gap-6 overflow-x-clip">
        <p className="text-[13px] font-bold text-[var(--tempel-warn)]">LINK SEKALI BUKA</p>
        <h1 className="text-[40px] font-bold text-[var(--tempel-ink)] md:text-[56px]">
          Link tidak bisa dibuka.
        </h1>
        <p role="alert" className="text-[17px] text-[var(--tempel-muted)]">
          {state.message}
        </p>
        {state.retry === true ? (
          <button
            type="button"
            onClick={onReveal}
            className="w-fit bg-[var(--tempel-ink)] px-4 py-4 text-[15px] font-bold text-[var(--tempel-white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
          >
            Coba lagi
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <section aria-label="Reveal" className="flex w-full min-w-0 flex-col gap-6 overflow-x-clip">
      <p className="text-[13px] font-bold text-[var(--tempel-warn)]">LINK SEKALI BUKA</p>
      <h1 className="text-[40px] font-bold text-[var(--tempel-ink)] md:text-[56px]">
        Seseorang mengirim rahasia untukmu.
      </h1>
      <p className="text-[17px] text-[var(--tempel-muted)]">
        Klik tombol untuk tampilkan. Server hapus link saat itu juga.
      </p>
      <button
        type="button"
        onClick={onReveal}
        disabled={state.status === "loading"}
        className="w-fit bg-[var(--tempel-ink)] px-4 py-4 text-[15px] font-bold text-[var(--tempel-white)] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tempel-signal)]"
      >
        {state.status === "loading" ? "Membuka…" : "Tampilkan dan hapus link"}
      </button>
    </section>
  );
}
