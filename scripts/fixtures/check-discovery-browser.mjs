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
    ["tablet", { width: 768, height: 1024 }],
    ["mobile", { width: 390, height: 844 }],
    ["small-mobile", { width: 360, height: 780 }],
  ]) for (const colorScheme of ["dark", "light"]) {
    const context = await browser.newContext({ viewport, colorScheme, serviceWorkers: "block" });
    // Model a browser without PWA support while the fixture blocks workers.
    // Otherwise Workbox attempts registration and throws on the blocked result.
    await context.addInitScript(theme => {
      Reflect.deleteProperty(Navigator.prototype, "serviceWorker");
      localStorage.setItem("theme", theme);
    }, colorScheme);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // Prevent analytics, providers and other external calls from fixture browsers.
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === parsed.origin || ["data:", "blob:"].includes(url.protocol)
        ? route.continue() : route.abort();
    });
    for (const [route, slug] of [["/topics", "topics"], ["/quizzes", "quizzes"], ["/quizzes?sport=Football", "football"], ["/topics/cricket", "cricket"], ["/", "home"], ["/search", "search"], ["/quizzes/european-cup", "quiz-detail"]]) {
      const response = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 60000 });
      assert.ok(response?.ok(), `${name}: ${route} response ${response?.status()}`);
      await page.locator("h1:visible").first().waitFor({ state: "visible", timeout: 30000 });
      assert.ok(await page.locator("html").evaluate((element, theme) => element.classList.contains(theme), colorScheme), "Expected theme applied");
      if (slug === "topics") {
        await page.locator('a[href="/topics/cricket"]').first().waitFor({ state: "visible" });
        assert.ok(await page.locator('a[href="/topics/football"]').count());
        assert.equal(await page.locator('a[href="/topics/sports"]').count(), 0);
        assert.equal(await page.locator('a[href="/topics/cricket"]').count(), 1);
        const search = page.getByRole("searchbox", { name: "Search sports topics" });
        await search.fill("  no match  ");
        await page.getByRole("status").filter({ hasText: "No sports match" }).waitFor();
        assert.equal(await page.locator('a[href="/topics/cricket"]').count(), 0);
        await page.getByRole("button", { name: "Clear search" }).press("Enter");
        assert.ok(await search.evaluate(element => element.ownerDocument.activeElement === element), "Clear search returns keyboard focus");
        assert.equal(await search.inputValue(), "");
        await page.locator('a[href="/topics/cricket"]').waitFor();
      }
      if (slug === "quizzes") {
        await page.locator('a[href="/topics/badminton"]').first().waitFor({ state: "visible" });
        const rail = page.getByRole("region", { name: "Football quizzes", exact: true });
        await rail.waitFor();
        const geometry = await rail.evaluate(element => ({ width: element.clientWidth, content: element.scrollWidth }));
        if (geometry.content > geometry.width + 1) {
          const right = page.getByRole("button", { name: "Scroll Football quizzes right" });
          await right.waitFor({ state: "visible" });
          assert.equal(await right.isEnabled(), true);
          const before = await rail.evaluate(element => element.scrollLeft);
          await right.press("Enter");
          await page.waitForFunction(({ element, before }) => element.scrollLeft > before + 1, { element: await rail.elementHandle(), before });
        } else {
          assert.equal(await page.getByRole("button", { name: "Scroll Football quizzes right" }).count(), 0);
        }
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
      if (slug === "search") {
        const search = page.getByRole("searchbox", { name: "Search quizzes and topics" });
        await search.fill("World Cup");
        await page.getByRole("combobox", { name: "Quiz sport" }).selectOption("Football");
        await page.getByRole("button", { name: "Search", exact: true }).click();
        await page.getByRole("link", { name: /World Cup Legends/ }).first().waitFor();
        assert.equal(new URL(page.url()).searchParams.get("sport"), "Football");
        assert.equal(await page.locator('a[href="/quizzes/super-bowl-history"]').count(), 0);
        assert.equal(await page.getByRole("alert").filter({ hasText: "unavailable" }).count(), 0);
      }
      if (slug === "quiz-detail") {
        await page.getByRole("link", { name: "Sign in to play" }).waitFor();
        assert.equal(await page.locator('a[href="/quizzes/european-cup/play"]').count(), 0);
      }
      await page.screenshot({ path: `${dir}/${name}-${colorScheme}-${slug}.png`, fullPage: true });
      const geometry = await page.locator("html").evaluate(element => ({
        viewport: element.clientWidth,
        width: element.scrollWidth,
      }));
      assert.ok(geometry.width <= geometry.viewport + 2, `${name} ${route}: horizontal page overflow ${JSON.stringify(geometry)}`);
      console.log(`PASS: ${name}/${colorScheme} ${route}`);
    }
    assert.deepEqual(errors, [], `${name} browser page errors`);
    await context.close();
  }
} finally {
  await browser.close();
}
