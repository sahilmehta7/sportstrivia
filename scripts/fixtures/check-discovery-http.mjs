import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const base = new URL(process.env.FIXTURE_APP_URL || "http://127.0.0.1:3200");
assert.equal(base.hostname, "127.0.0.1");
// Read-only SSR smoke checks; does not claim rendered layout or interaction.
const cases = [
  ["/topics", ["Cricket", "Football", "Badminton"], ['a[href="/topics/cricket"]', 'a[href="/topics/football"]', 'a[href="/topics/badminton"]']],
  ["/quizzes", ["Cricket", "Football", "Badminton"], ['a[href="/topics/badminton"]']],
  ["/quizzes?sport=Football", ["The European Cup", "World Cup Legends", "Premier League History"], ['a[href="/quizzes/world-cup-legends"]']],
  ["/topics/cricket", ["Cricket", "IPL Finals: The Deciders"], ['a[href="/quizzes/ipl-finals-deciders"]']],
  ["/", ["Sports trivia for real fans"], ['a[href="/quizzes"]']],
  ["/search", ["Search sports trivia"], ['form[method="get"]', 'input[name="search"]']],
  ["/quizzes/european-cup", ["The European Cup", "Sign in to play"], ['a[href^="/auth/signin?callbackUrl="]']],
  ["/quizzes/scheduled-cricket", ["Scheduled Cricket Quiz", "Opens "], ['a[href="/quizzes"]']],
  ["/search?search=Cricket", ["Matching topics", "Cricket"], ['a[href="/topics/cricket"]']],
  ["/search?search=World%20Cup", ["World Cup Legends"], ['a[href="/quizzes/world-cup-legends"]']],
];
for (const [route, expectedText, selectors] of cases) {
  const response = await fetch(new URL(route, base));
  assert.equal(response.status, 200, route);
  const html = await response.text();
  const doc = new JSDOM(html).window.document;
  assert.ok(doc.querySelector("h1"), `${route} missing h1`);
  for (const text of expectedText) assert.ok(doc.body.textContent.includes(text), `${route} missing ${text}`);
  for (const selector of selectors) assert.ok(doc.querySelector(selector), `${route} missing ${selector}`);
  if (route === "/topics") {
    assert.equal(doc.querySelector('a[href="/topics/sports"]'), null);
    assert.equal(doc.querySelectorAll('a[href="/topics/cricket"]').length, 1);
  }
  if (route.includes("?sport=Football")) {
    assert.equal(doc.querySelector('a[href="/quizzes/super-bowl-history"]'), null);
    assert.equal(doc.querySelector('a[href="/quizzes/cricket-captains"]'), null);
  }
  doc.defaultView.close();
  console.log(`PASS: server-rendered ${route}`);
}

// Public search must remain usable when Redis credentials are absent.
for (const [route, verify] of [
  ["/api/quizzes?search=World%20Cup", data => assert.ok(data.quizzes.some(quiz => quiz.slug === "world-cup-legends"))],
  ["/api/search/suggestions", data => assert.ok(Array.isArray(data.suggestions.trending))],
]) {
  const response = await fetch(new URL(route, base));
  assert.equal(response.status, 200, route);
  verify((await response.json()).data);
  console.log(`PASS: public API ${route}`);
}
