import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";

const KEY = "A".repeat(43);
const VALID_ID = "h".repeat(22);
const MULTILINE_SECRET = "first line\n  indented second\n\ntrail  ";

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
}

async function createLink(page: Page, secret = "browser-secret", password?: string) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Secret" }).fill(secret);
  if (password !== undefined) {
    await page.getByLabel(/password tambahan/i).fill(password);
  }
  await page.getByRole("button", { name: /buat link/i }).click();
  const linkText = await page.locator("p").filter({ hasText: "/s/" }).first().textContent();
  expect(linkText).toContain("/s/");
  return linkText!.trim();
}

test.describe.configure({ mode: "serial" });

test("browser encrypts, reveals, copies exactly, and burns", async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.clipboard.writeText.bind(navigator.clipboard);
    (window as Window & { copiedText?: string }).copiedText = "";
    navigator.clipboard.writeText = (text: string) => {
      (window as Window & { copiedText?: string }).copiedText = text;
      return original(text);
    };
  });
  const link = await createLink(page, MULTILINE_SECRET);
  expect(page.getByRole("textbox", { name: "Secret" })).toHaveValue("");

  await page.goto(link);
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  const copyButton = page.getByRole("button", { name: /salin rahasia/i });
  await expect(copyButton).toBeVisible();
  const panel = copyButton.locator("..");
  expect(await panel.locator("p").first().textContent()).toBe(MULTILINE_SECRET);

  await copyButton.click();
  await expect(page.getByRole("button", { name: "Tersalin" })).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { copiedText?: string }).copiedText)).toBe(MULTILINE_SECRET);

  await page.reload();
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByRole("heading", { name: /link sudah hangus/i })).toBeVisible();
});

test("password-protected secrets require the password and wrong attempts do not burn", async ({ page }) => {
  const secret = "password-protected-browser-secret";
  const password = "correct horse battery staple";
  const link = await createLink(page, secret, password);

  await page.goto(link);
  await expect(page.getByLabel(/^password$/i)).toBeVisible();
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByText("Password wajib diisi.")).toBeVisible();

  await page.getByLabel(/^password$/i).fill("wrong password");
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByText("Password salah atau link tidak valid.")).toBeVisible();

  await page.getByLabel(/^password$/i).fill(password);
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByText(secret)).toBeVisible();

  await page.reload();
  await page.getByLabel(/^password$/i).fill(password);
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByRole("heading", { name: /link sudah hangus/i })).toBeVisible();
});

test("captures the twelve gate states as review artifacts", async ({ page }, testInfo) => {
  await page.goto("/");
  await capture(page, testInfo, "01-composer-idle");

  let createFixture: "pass" | "busy" | "error" = "pass";
  await page.route("**/api/secrets", async (route) => {
    const fixture = createFixture;
    if (fixture === "busy") {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.fulfill({ status: 500, body: "busy fixture" });
    } else if (fixture === "error") {
      await route.fulfill({ status: 500, body: "error fixture" });
    } else {
      await route.continue();
    }
  });
  createFixture = "busy";
  await page.getByRole("textbox", { name: "Secret" }).fill("busy secret");
  void page.getByRole("button", { name: /buat link/i }).click();
  await expect(page.getByRole("button", { name: /membuat/i })).toBeVisible();
  await capture(page, testInfo, "02-composer-busy");
  createFixture = "error";
  await page.goto("/");
  await page.getByRole("textbox", { name: "Secret" }).fill("error secret");
  await page.getByRole("button", { name: /buat link/i }).click();
  await expect(page.locator("p[role=\"alert\"]")).toBeVisible();
  await capture(page, testInfo, "03-composer-error");
  createFixture = "pass";

  const link = await createLink(page);
  await capture(page, testInfo, "04-composer-link");

  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
  });
  await page.goto("/");
  const copyFailLink = await createLink(page);
  expect(copyFailLink).toContain("/s/");
  await page.getByRole("button", { name: /salin link/i }).click();
  await expect(page.locator("p[role=\"alert\"]")).toBeVisible();
  await capture(page, testInfo, "05-composer-copy-failed");

  await page.goto(`/s/${VALID_ID}#${KEY}`);
  await capture(page, testInfo, "06-reveal-idle");

  await page.route("**/api/secrets/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.fulfill({ status: 500, body: "loading fixture" });
  }, { times: 1 });
  await page.goto(`/s/${VALID_ID}#${KEY}`);
  void page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByRole("button", { name: /membuka/i })).toBeVisible();
  await capture(page, testInfo, "07-reveal-loading");
  await page.goto(link);
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByRole("button", { name: /salin rahasia/i })).toBeVisible();
  await capture(page, testInfo, "08-reveal-done");

  await page.reload();
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByRole("heading", { name: /link sudah hangus/i })).toBeVisible();
  await capture(page, testInfo, "09-reveal-burned");

  const expiredId = "e".repeat(22);
  const db = new DatabaseSync(join(tmpdir(), "tempel-playwright-harness.db"));
  try {
    db.prepare("INSERT OR REPLACE INTO secrets (id, ciphertext, iv, expires_at, state) VALUES (?, ?, ?, ?, 'created')")
      .run(expiredId, "Y2k", "AAAAAAAAAAAAAAAA", Date.now() - 1_000);
  } finally {
    db.close();
  }
  await page.goto(`/s/${expiredId}#${KEY}`);
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByRole("heading", { name: /link kedaluwarsa/i })).toBeVisible();
  await capture(page, testInfo, "10-reveal-expired");

  await page.goto(`/s/${VALID_ID}#${KEY}`);
  await page.getByRole("button", { name: /tampilkan dan hapus link/i }).click();
  await expect(page.getByRole("heading", { name: "Link tidak tersedia." })).toBeVisible();
  await capture(page, testInfo, "11-reveal-unavailable");

  await page.goto(`/s/${VALID_ID}`);
  await expect(page.locator("p[role=\"alert\"]")).toBeVisible();
  await capture(page, testInfo, "12-reveal-failed");
});
