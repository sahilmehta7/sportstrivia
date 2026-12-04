/** @jest-environment node */
import { authorizationRedirect, type FirstPartyConfig, parseAuthorization, registerClient, sha256 } from "./first-party-oauth";

const config: FirstPartyConfig = {
  mode: "first-party", issuer: "https://quiz.example.com", resource: "https://quiz.example.com/api/mcp",
  secret: "test-signing-secret-that-is-not-used-in-production",
};
const redirect = "http://127.0.0.1:43127/callback/codex-test";
const verifier = "a".repeat(43);
const client = registerClient(config, { redirect_uris: [redirect], token_endpoint_auth_method: "none" })!;
const request = {
  response_type: "code", client_id: client.client_id, redirect_uri: redirect, resource: config.resource,
  code_challenge: sha256(verifier), code_challenge_method: "S256", state: "test-state", scope: "sportstrivia:read",
};

test("registers a loopback client and preserves state and issuer in the callback", () => {
  const result = parseAuthorization(config, request);
  expect(result?.scope).toBe("sportstrivia:read");
  const callback = new URL(authorizationRedirect(config, result!, { code: "test-code" }));
  expect(callback.origin + callback.pathname).toBe(redirect);
  expect(Object.fromEntries(callback.searchParams)).toEqual({
    code: "test-code", state: "test-state", iss: config.issuer,
  });
});

test.each([
  "https://chatgpt.com.attacker.example/connector_platform_oauth_redirect",
  "http://127.0.0.1.attacker.example:4000/callback",
  "http://127.0.0.1:4000/callback?forward=https://attacker.example",
  "https://attacker.example/callback",
])("rejects unexpected callback %s", uri => {
  expect(registerClient(config, { redirect_uris: [uri] })).toBeNull();
});

test.each([
  { redirect_uri: "http://127.0.0.1:43128/callback/codex-test" },
  { resource: "https://other.example.com/api/mcp" },
  { code_challenge_method: "plain" },
  { scope: "sportstrivia:admin" },
  { client_id: client.client_id + "a" },
])("rejects invalid authorization request %j", patch => {
  expect(parseAuthorization(config, { ...request, ...patch })).toBeNull();
});
