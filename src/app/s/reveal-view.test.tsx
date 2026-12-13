import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FragmentKey } from "@/secret/crypto";
import { bytesToBase64Url } from "@/secret/base64";

vi.mock("@/secret/reveal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/secret/reveal")>();
  return { ...actual, revealSecret: vi.fn() };
});

import {
  revealSecret,
  RevealBurnedError,
  RevealExpiredError,
  RevealNetworkError,
  RevealPasswordError,
} from "@/secret/reveal";
import { RevealView } from "./reveal-view";

const revealMock = vi.mocked(revealSecret);
const KEY = "A".repeat(43);
const protectedFragmentBytes = new Uint8Array(77);
protectedFragmentBytes[0] = 1;
const PROTECTED_KEY = bytesToBase64Url(protectedFragmentBytes);

function setFragmentKey(key: string): void {
  window.location.hash = key === "" ? "" : `#${key}`;
}

describe("<RevealView />", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setFragmentKey(KEY);
  });

  afterEach(() => {
    cleanup();
    window.location.hash = "";
  });

  it("renders the idle reveal prompt with design tokens", async () => {
    const { container } = render(<RevealView id="abc_123" />);
    expect(
      screen.getByText(/seseorang mengirim rahasia untukmu/i),
    ).not.toBeNull();
    expect(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    ).not.toBeNull();
    expect(screen.queryByLabelText(/^password$/i)).toBeNull();
    expect(revealMock).not.toHaveBeenCalled();
    const eyebrow = screen.getByText(/link sekali buka/i);
    expect(eyebrow.className).toMatch(/--tempel-warn/);
    expect(container.querySelector("h1")?.className).toMatch(/--tempel-ink/);
  });

  it("requires the password field for a password-protected link", async () => {
    const user = userEvent.setup();
    setFragmentKey(PROTECTED_KEY);
    render(<RevealView id="abc_123" />);

    expect(screen.getByLabelText(/^password$/i)).not.toBeNull();
    expect(screen.getByText(/link ini diproteksi password/i)).not.toBeNull();
    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect((await screen.findByRole("alert")).textContent).toBe("Password wajib diisi.");
    expect(revealMock).not.toHaveBeenCalled();
  });

  it("passes the entered password to the local reveal flow", async () => {
    const user = userEvent.setup();
    setFragmentKey(PROTECTED_KEY);
    revealMock.mockResolvedValue("db-prod-9f2k");
    render(<RevealView id="abc_123" />);

    await user.type(screen.getByLabelText(/^password$/i), "correct horse battery staple");
    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect(await screen.findByText("db-prod-9f2k")).not.toBeNull();
    expect(revealMock).toHaveBeenCalledWith({
      id: "abc_123",
      key: PROTECTED_KEY,
      password: "correct horse battery staple",
    });
  });

  it("submits a protected reveal when Enter is pressed in the password field", async () => {
    const user = userEvent.setup();
    setFragmentKey(PROTECTED_KEY);
    revealMock.mockResolvedValue("db-prod-9f2k");
    render(<RevealView id="abc_123" />);

    await user.type(
      screen.getByLabelText(/^password$/i),
      "correct horse battery staple{enter}",
    );

    expect(await screen.findByText("db-prod-9f2k")).not.toBeNull();
    expect(revealMock).toHaveBeenCalledWith({
      id: "abc_123",
      key: PROTECTED_KEY,
      password: "correct horse battery staple",
    });
  });

  it("keeps the prompt after a wrong password and allows a correction", async () => {
    const user = userEvent.setup();
    setFragmentKey(PROTECTED_KEY);
    revealMock
      .mockRejectedValueOnce(new RevealPasswordError())
      .mockResolvedValueOnce("db-prod-9f2k");
    render(<RevealView id="abc_123" />);

    await user.type(screen.getByLabelText(/^password$/i), "wrong password");
    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Password salah atau link tidak valid.",
    );
    expect(screen.getByLabelText(/^password$/i)).not.toBeNull();
    expect(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    ).not.toBeNull();

    await user.clear(screen.getByLabelText(/^password$/i));
    await user.type(screen.getByLabelText(/^password$/i), "correct horse battery staple");
    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect(await screen.findByText("db-prod-9f2k")).not.toBeNull();
    expect(revealMock).toHaveBeenCalledTimes(2);
    expect(revealMock).toHaveBeenNthCalledWith(2, {
      id: "abc_123",
      key: PROTECTED_KEY,
      password: "correct horse battery staple",
    });
  });

  it("fetches exactly once on click and shows the secret plus the burned notice", async () => {
    const user = userEvent.setup();
    revealMock.mockResolvedValue("db-prod-9f2k");
    render(<RevealView id="abc_123" />);

    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect(
      await screen.findByText(/rahasia terbuka\. link sudah hangus/i),
    ).not.toBeNull();
    expect(await screen.findByText("db-prod-9f2k")).not.toBeNull();
    expect(await screen.findByText(/salin sekarang/i)).not.toBeNull();
    expect(await screen.findByText(/didekripsi lokal/i)).not.toBeNull();
    const doneEyebrow = await screen.findByText(/^link hangus$/i);
    expect(doneEyebrow.className).toMatch(/--tempel-signal/);
    expect(revealMock).toHaveBeenCalledTimes(1);
    expect(revealMock).toHaveBeenCalledWith({
      id: "abc_123",
      key: KEY as FragmentKey,
    });
  });

  it("renders the revealed secret panel in mono break-all", async () => {
    const user = userEvent.setup();
    revealMock.mockResolvedValue("db-prod-9f2k");
    render(<RevealView id="abc_123" />);
    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );
    const secret = await screen.findByText("db-prod-9f2k");
    expect(secret.className).toMatch(/font-mono/);
    expect(secret.className).toMatch(/break-all/);
  });

  it("holds the revealed secret and local-decrypt note in one paper panel", async () => {
    const user = userEvent.setup();
    revealMock.mockResolvedValue("db-prod-9f2k");
    render(<RevealView id="abc_123" />);
    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );
    const secret = await screen.findByText("db-prod-9f2k");
    const note = screen.getByText("Didekripsi lokal. Salin sekarang.");
    const panel = secret.parentElement;
    expect(panel?.className).toMatch(/--tempel-paper/);
    expect(note.parentElement).toBe(panel);
    expect(note.className).toMatch(/--tempel-muted/);
  });

  it("gives burned, expired, and failed distinct headings", async () => {
    const user = userEvent.setup();
    const headings: string[] = [];
    for (const err of [
      new RevealBurnedError(),
      new RevealExpiredError(),
      new RevealNetworkError(),
    ]) {
      revealMock.mockRejectedValueOnce(err);
      render(<RevealView id="abc_123" />);
      await user.click(
        screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
      );
      await screen.findByRole("alert");
      headings.push(screen.getByRole("heading", { level: 1 }).textContent ?? "");
      cleanup();
    }
    expect(headings).toEqual([
      "Link sudah hangus.",
      "Link kedaluwarsa.",
      "Link tidak bisa dibuka.",
    ]);
  });

  it("shows loading with canvas tokens while the reveal is in flight", async () => {
    const user = userEvent.setup();
    revealMock.mockImplementation(() => new Promise<string>(() => {}));
    const { container } = render(<RevealView id="abc_123" />);

    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    const loadingButton = await screen.findByRole("button", {
      name: /membuka/i,
    });
    expect(loadingButton.hasAttribute("disabled")).toBe(true);
    expect(loadingButton.className).toMatch(/--tempel-ink/);
    expect(container.querySelector("h1")?.className).toMatch(/--tempel-ink/);
    expect(revealMock).toHaveBeenCalledTimes(1);
  });

  it("does not refetch when the reveal button is pressed twice", async () => {
    const user = userEvent.setup();
    revealMock.mockImplementation(
      () => new Promise<string>(() => {}),
    );
    render(<RevealView id="abc_123" />);

    const button = screen.getByRole("button", {
      name: /tampilkan dan hapus link/i,
    });
    await user.click(button);
    await user.click(button);
    expect(revealMock).toHaveBeenCalledTimes(1);
  });

  it("does not show a retry button after a server response", async () => {
    const user = userEvent.setup();
    revealMock.mockRejectedValue(new Error("Link hangus."));
    render(<RevealView id="abc_123" />);

    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(
      screen.queryByRole("button", { name: /tampilkan dan hapus link/i }),
    ).toBeNull();
  });

  it("shows the burned view after a second open", async () => {
    const user = userEvent.setup();
    revealMock.mockRejectedValue(new RevealBurnedError());
    render(<RevealView id="abc_123" />);

    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect(
      await screen.findByRole("heading", { name: /link sudah hangus/i }),
    ).not.toBeNull();
    expect(screen.getByText(/pernah dibuka/i)).not.toBeNull();
    const burnedEyebrow = screen.getByText(/^link hangus$/i);
    expect(burnedEyebrow.className).toMatch(/--tempel-warn/);
    expect(
      screen.queryByRole("button", { name: /tampilkan dan hapus link/i }),
    ).toBeNull();
  });

  it("shows the expired view past the TTL", async () => {
    const user = userEvent.setup();
    revealMock.mockRejectedValue(new RevealExpiredError());
    render(<RevealView id="abc_123" />);

    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect(
      await screen.findByRole("heading", { name: /link kedaluwarsa/i }),
    ).not.toBeNull();
    expect(screen.getByText(/batas waktu/i)).not.toBeNull();
    const expiredEyebrow = screen.getByText(/^link kedaluwarsa$/i);
    expect(expiredEyebrow.className).toMatch(/--tempel-warn/);
    expect(
      screen.queryByRole("button", { name: /tampilkan dan hapus link/i }),
    ).toBeNull();
  });

  it("shows a terminal unavailable view when the API no longer has the link", async () => {
    const user = userEvent.setup();
    const actual = await vi.importActual<typeof import("@/secret/reveal")>("@/secret/reveal");
    revealMock.mockImplementationOnce(actual.revealSecret);
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ error: "unknown" }), { status: 404 }),
    ));
    try {
      render(<RevealView id={"a".repeat(22)} />);
      await user.click(
        screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
      );

      expect(await screen.findByRole("heading", { name: "Link tidak tersedia." })).not.toBeNull();
      expect(screen.getByText("Minta pengirim buat link baru.")).not.toBeNull();
      expect(screen.getByRole("alert")).not.toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("allows retry only when no response was received", async () => {
    const user = userEvent.setup();
    revealMock.mockRejectedValueOnce(new RevealNetworkError());
    revealMock.mockResolvedValueOnce("db-prod-9f2k");
    render(<RevealView id="abc_123" />);

    const button = screen.getByRole("button", {
      name: /tampilkan dan hapus link/i,
    });
    await user.click(button);
    expect(await screen.findByRole("alert")).not.toBeNull();
    await user.click(
      screen.getByRole("button", { name: /coba lagi/i }),
    );
    expect(await screen.findByText("db-prod-9f2k")).not.toBeNull();
    expect(revealMock).toHaveBeenCalledTimes(2);
  });

  it("shows a failure notice when the fragment key is missing", async () => {
    setFragmentKey("");
    render(<RevealView id="abc_123" />);
    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(revealMock).not.toHaveBeenCalled();
  });

  it("shows a failure notice when the reveal request fails", async () => {
    const user = userEvent.setup();
    revealMock.mockRejectedValue(new RevealNetworkError());
    render(<RevealView id="abc_123" />);

    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(revealMock).toHaveBeenCalledTimes(1);
  });
  it("preserves a multiline secret visually and copies the exact decrypted string", async () => {
    const user = userEvent.setup();
    const secret = "first line\n  indented second\n\ntrail  ";
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    revealMock.mockResolvedValue(secret);
    const { container } = render(<RevealView id="abc_123" />);

    await user.click(
      screen.getByRole("button", { name: /tampilkan dan hapus link/i }),
    );

    const rendered = await screen.findByText((_, element) => element?.textContent === secret);
    expect(rendered.className).toMatch(/whitespace-pre-wrap/);
    await user.click(screen.getByRole("button", { name: /salin rahasia/i }));
    expect(writeText).toHaveBeenCalledWith(secret);
    expect(container.textContent).toContain("Didekripsi lokal. Salin sekarang.");
  });

});
