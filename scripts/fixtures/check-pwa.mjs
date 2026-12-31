/* global document, caches */
import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = "http://127.0.0.1:3200";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(origin + "/topics", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(i => i.sizes === size + "x" + size);
    assert.equal((await context.request.get(new URL(icon.src, origin).href)).status(), 200);
  }
  await page.evaluate(async () => {
    for (const url of ["/api/auth/session", "/api/quizzes?search=Cricket"]) {
      if (!(await fetch(url)).ok) throw Error(url);
    }
  });
  assert.deepEqual(await page.evaluate(() => caches.keys()), []);
  await context.setOffline(true);
  await page.goto(origin + "/quizzes?offline-check=1", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", {name: "You’re offline"}).waitFor();
  assert.equal(await page.evaluate(() => fetch("/api/auth/session").then(() => true, () => false)), false);
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await page.locator('a[href="/topics/badminton"]').first().waitFor();
  console.log("PASS: active worker, manifest, icons, cache isolation, offline fallback and reconnect");
} finally { await browser.close(); }
