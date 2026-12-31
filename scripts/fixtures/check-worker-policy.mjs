import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
const listeners = {};
const deleted = [];
const scope = "https://fixture.test/";
const old = ["apis", "pages", "pages-rsc", "start-url", "workbox-precache-v2-" + scope];
runInNewContext(readFileSync("public/sw.js", "utf8"), {
  self: { registration: { scope }, location: new URL(scope), clients: { claim() {} },
    addEventListener(name, callback) { listeners[name] = callback; } },
  caches: { keys: async () => [...old, "other-app"], delete: name => deleted.push(name) },
  importScripts() {}, URL, Response, fetch: async () => { throw Error("offline"); },
});
let ready;
listeners.activate({ waitUntil(promise) { ready = promise; } });
await ready;
assert.deepEqual(deleted, old);
for (const [path, method, mode] of [
  ["api/attempts/test", "GET", "navigate"], ["api/auth/session", "GET", "cors"],
  ["api/attempts", "POST", "navigate"], ["profile", "GET", "cors"],
  ["https://external.test/", "GET", "navigate"],
]) {
  listeners.fetch({ request: { url: new URL(path, scope), method, mode }, respondWith() { assert.fail(path); } });
}
let fallback;
listeners.fetch({ request: { url: scope, method: "GET", mode: "navigate" }, respondWith(p) { fallback = p; } });
assert.equal((await fallback).status, 503);
assert.equal((await fallback).headers.get("Cache-Control"), "no-store");
console.log("PASS: legacy cache cleanup, API bypass and offline document");
