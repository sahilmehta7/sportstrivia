/**
 * @jest-environment node
 */
import { authorizeMcp, oauthConfig, readScope } from "./oauth";

const config: NonNullable<ReturnType<typeof oauthConfig>> = {
  resource: "https://staging.example.com/api/mcp",
  issuer: "https://identity.example.com/",
  introspectionUrl: "https://identity.example.com/introspect",
  clientId: "introspection-client",
  secret: "introspection-secret",
  owner: "site-owner",
  allowedClients: ["codex-client"],
};

const claims = {
  active: true,
  aud: config.resource,
  exp: Math.floor(Date.now() / 1000) + 600,
  iss: config.issuer,
  sub: config.owner,
  client_id: "codex-client",
  scope: readScope,
};

const request = new Request(config.resource, { headers: { Authorization: "Bearer example" } });

afterEach(() => jest.restoreAllMocks());

test("accepts a scoped token for the configured owner, client and resource", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue(Response.json(claims));
  await expect(authorizeMcp(request, config)).resolves.toMatchObject({
    subject: config.owner,
    scopes: new Set([readScope]),
  });
});

test.each([
  { active: false },
  { iss: "https://different.example.com" },
  { sub: "different-user" },
  { aud: "https://different.example.com/api/mcp" },
  { client_id: "unregistered-client" },
  { exp: 0 },
])("denies a token with these claims %j", async overrides => {
  jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ ...claims, ...overrides }));
  await expect(authorizeMcp(request, config)).resolves.toBeNull();
});
