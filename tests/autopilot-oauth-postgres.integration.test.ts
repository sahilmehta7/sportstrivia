/** @jest-environment node */
export {};

const origin = "https://quiz.example.com";
const resource = origin + "/api/mcp";
const redirectUri = "http://127.0.0.1:43127/callback/codex-test";
const verifier = "a".repeat(43);
const owner = "ci-oauth-fixture-admin";
function input(path: string, body: Record<string, string> | URLSearchParams, bearer?: string) {
  const form = body instanceof URLSearchParams;
  return new Request(origin + path, {
    method: "POST",
    headers: {
      "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json",
      ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
    },
    body: form ? body as URLSearchParams : JSON.stringify(body),
  });
}

const runPostgresTest = process.env.RUN_AUTOPILOT_OAUTH_POSTGRES_TEST === "1";

(runPostgresTest ? describe : describe.skip)("first-party OAuth with PostgreSQL", () => {
  let prisma: typeof import("@/lib/db").prisma | undefined;

  beforeAll(async () => {
    const database = new URL(process.env.DATABASE_URL ?? "");
    if (database.hostname !== "localhost" || database.pathname !== "/sportstrivia") {
      throw new Error("This test requires the disposable local PostgreSQL database.");
    }
    jest.replaceProperty(process, "env", {
      ...process.env,
      SPORTSTRIVIA_MCP_FIRST_PARTY_ENABLED: "true",
      SPORTSTRIVIA_MCP_RESOURCE: resource,
      SPORTSTRIVIA_MCP_SIGNING_SECRET: "throwaway-ci-signing-secret-not-for-deployment",
    });
    ({ prisma } = await import("@/lib/db"));
    await prisma.$executeRawUnsafe('INSERT INTO "User" (id, role) VALUES ($1, $2)', owner, "ADMIN");
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await prisma?.$disconnect();
  });

  test("discovers, registers, spends a code exactly once, limits tools by scope and revokes access", async () => {
    const [
      { GET: discoverIssuer }, { GET: discoverResource }, { POST: register }, { POST: token },
      { POST: revoke }, { POST: mcp }, { firstPartyConfig, parseAuthorization, sha256 }, { issueCode },
    ] = await Promise.all([
      import("@/app/.well-known/oauth-authorization-server/route"),
      import("@/app/.well-known/oauth-protected-resource/api/mcp/route"),
      import("@/app/api/mcp/oauth/register/route"),
      import("@/app/api/mcp/oauth/token/route"),
      import("@/app/api/mcp/oauth/revoke/route"),
      import("@/app/api/mcp/route"),
      import("@/lib/autopilot/first-party-oauth"),
      import("@/lib/autopilot/oauth-grants"),
    ]);
    const rpc = (method: string, bearer?: string) =>
      mcp(input("/api/mcp", { jsonrpc: "2.0", id: "1", method }, bearer));
    const issuer = await discoverIssuer(new Request(origin + "/.well-known/oauth-authorization-server")).json();
    const metadata = await discoverResource().json();
    expect(issuer.issuer).toBe(origin);
    expect(metadata.authorization_servers).toEqual([origin]);
    expect(metadata.scopes_supported).toEqual(issuer.scopes_supported);
    expect(metadata.scopes_supported).toEqual([
      "sportstrivia:read", "sportstrivia:drafts", "sportstrivia:quiz-write",
      "sportstrivia:publish", "sportstrivia:analytics", "sportstrivia:operations",
    ]);
    const unauthorized = await rpc("tools/list");
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("WWW-Authenticate")).toContain("oauth-protected-resource");

    const registration = await register(new Request(origin + "/api/mcp/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ redirect_uris: [redirectUri], token_endpoint_auth_method: "none" }),
    }));
    expect(registration.status).toBe(201);
    const { client_id } = await registration.json();
    const config = firstPartyConfig()!;
    const authorization = parseAuthorization(config, {
      response_type: "code", client_id, redirect_uri: redirectUri, resource, state: "test-state",
      code_challenge_method: "S256", code_challenge: sha256(verifier), scope: "sportstrivia:read",
    });
    expect(authorization).not.toBeNull();
    // In production Google sign-in and consent establish this admin identity.
    const code = await issueCode(config, authorization!, owner, "test-consent");
    expect(await issueCode(config, authorization!, owner, "test-consent")).toBe(code);

    const exchange = (code_verifier: string) => token(input("/api/mcp/oauth/token", new URLSearchParams({
      grant_type: "authorization_code", client_id, code, redirect_uri: redirectUri, code_verifier, resource,
    })));
    expect((await exchange("b".repeat(43))).status).toBe(400);
    const responses = await Promise.all([exchange(verifier), exchange(verifier)]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 400]);
    const { access_token, refresh_token } = await responses.find(response => response.ok)!.json();

    const available = await (await rpc("tools/list", access_token)).json();
    const names = available.result.tools.map((tool: { name: string }) => tool.name);
    expect(names).toContain("search_quizzes");
    expect(names).not.toContain("queue_quiz_draft");
    expect(names).not.toContain("create_quiz");
    expect(names).not.toContain("publish_quiz");

    const refresh = await token(input("/api/mcp/oauth/token", new URLSearchParams({
      grant_type: "refresh_token", client_id, refresh_token, resource,
    })));
    expect(refresh.status).toBe(200);
    const rotated = await refresh.json();
    expect((await rpc("tools/list", access_token)).status).toBe(401);
    expect((await rpc("tools/list", rotated.access_token)).status).toBe(200);

    const revoked = await revoke(input("/api/mcp/oauth/revoke", new URLSearchParams({
      client_id, token: rotated.refresh_token,
    })));
    expect(revoked.status).toBe(200);
    expect((await rpc("tools/list", rotated.access_token)).status).toBe(401);
  });
});
