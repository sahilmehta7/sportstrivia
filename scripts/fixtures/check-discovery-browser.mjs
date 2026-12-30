import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
const base = process.env.FIXTURE_APP_URL || "http://127.0.0.1:3200";
const parsed = new URL(base);
assert.equal(parsed.hostname, "127.0.0.1", "Only verify a local fixture server");
const dir = process.env.FIXTURE_SCREENSHOT_DIR || "/tmp/sportstrivia-fixture-shots";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  for (const [name, viewport] of [
    ["desktop", { width: 1440, height: 950 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport, colorScheme: "dark", serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // Prevent analytics, providers and other external calls from fixture browsers.
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === parsed.origin || ["data:", "blob:"].includes(url.protocol)
        ? route.continue() : route.abort();
    });
    for (const [route, slug] of [["/topics", "topics"], ["/quizzes", "quizzes"], ["/quizzes?sport=Football", "football"], ["/topics/cricket", "cricket"], ["/", "home"]]) {
      const response = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 60000 });
      assert.ok(response?.ok(), `${name}: ${route} response ${response?.status()}`);
      await page.locator("h1").first().waitFor({ state: "visible", timeout: 30000 });
      if (slug === "topics") {
        await page.locator('a[href="/topics/cricket"]').first().waitFor({ state: "visible" });
        assert.ok(await page.locator('a[href="/topics/football"]').count());
        assert.equal(await page.locator('a[href="/topics/sports"]').count(), 0);
      }
      if (slug === "quizzes") {
        await page.locator('a[href="/topics/badminton"]').first().waitFor({ state: "visible" });
        await page.getByRole("heading", { name: "Football", exact: true }).waitFor();
      }
      if (slug === "football") {
        await page.getByText("World Cup Legends", { exact: true }).first().waitFor({ state: "visible" });
        assert.equal(await page.getByText("Super Bowl History", { exact: true }).count(), 0);
        assert.equal(await page.getByText("Cricket Captains", { exact: true }).count(), 0);
        assert.ok(await page.getByRole("link", { name: "Clear filters" }).count());
      }
      if (slug === "cricket") {
        await page.getByText("IPL Finals: The Deciders", { exact: true }).first().waitFor({ state: "visible" });
      }
      await page.screenshot({ path: `${dir}/${name}-${slug}.png`, fullPage: true });
      const geometry = await page.locator("html").evaluate(element => ({
        viewport: element.clientWidth,
        width: element.scrollWidth,
      }));
      assert.ok(geometry.width <= geometry.viewport + 2, `${name} ${route}: horizontal page overflow ${JSON.stringify(geometry)}`);
      console.log(`PASS: ${name} ${route}`);
    }
    assert.deepEqual(errors, [], `${name} browser page errors`);
    await context.close();
  }
} finally {
  await browser.close();
}
