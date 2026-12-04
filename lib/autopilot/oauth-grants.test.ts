/** @jest-environment node */
import { prisma } from "@/lib/db";
import { type FirstPartyConfig, registerClient, sha256 } from "./first-party-oauth";
import { checkAccessToken, exchangeCode, issueCode, revokeToken, rotateRefresh } from "./oauth-grants";

jest.mock("@/lib/db", () => ({
  prisma: {
    sportstriviaOAuthGrant: { upsert: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() },
    user: { findUnique: jest.fn() },
  },
}));

const db = prisma.sportstriviaOAuthGrant;
const lookup = db.findUnique as jest.Mock;
const update = db.updateMany as jest.Mock;
const role = prisma.user.findUnique as jest.Mock;
const config: FirstPartyConfig = {
  mode: "first-party", issuer: "https://quiz.example.com", resource: "https://quiz.example.com/api/mcp",
  secret: "test-signing-secret-that-is-not-used-in-production",
};
const redirectUri = "http://127.0.0.1:43127/callback/codex-test";
const clientId = registerClient(config, { redirect_uris: [redirectUri] })!.client_id;
const verifier = "a".repeat(43);
const code = "z".repeat(43);
const request = { code, clientId, redirectUri, resource: config.resource, verifier };
function grant() {
  return {
    id: "grant-1", ownerId: "admin-1", clientId, redirectUri, resource: config.resource, scope: "sportstrivia:read",
    challenge: sha256(verifier), codeHash: sha256(code), codeExpiresAt: new Date(Date.now() + 120_000), codeUsedAt: null,
    accessExpiresAt: new Date(Date.now() + 120_000), refreshExpiresAt: new Date(Date.now() + 120_000), revokedAt: null,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  lookup.mockResolvedValue(grant());
  update.mockResolvedValue({ count: 1 });
  role.mockResolvedValue({ role: "ADMIN" });
});

test("stores a code hash and atomically spends the code using PKCE", async () => {
  const issued = await issueCode(config, {
    response_type: "code", client_id: clientId, redirect_uri: redirectUri, resource: config.resource,
    code_challenge: sha256(verifier), code_challenge_method: "S256", state: "state", scope: "sportstrivia:read",
  }, "admin-1", "signed-consent-intent");
  expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({
    update: {},
    create: expect.objectContaining({ codeHash: sha256(issued), challenge: sha256(verifier) }),
  }));
  await expect(exchangeCode(config, { ...request, verifier: "b".repeat(43) })).resolves.toBeNull();
  expect(update).not.toHaveBeenCalled();
  const tokens = await exchangeCode(config, request);
  expect(tokens?.scope).toBe("sportstrivia:read");
  expect(update).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ codeUsedAt: null }),
    data: expect.objectContaining({ accessHash: sha256(tokens!.access_token) }),
  }));
  update.mockResolvedValueOnce({ count: 0 });
  await expect(exchangeCode(config, request)).resolves.toBeNull();
});

test("authorizes only currently active admins and supports token revocation", async () => {
  const tokens = (await exchangeCode(config, request))!;
  await expect(checkAccessToken(config, tokens.access_token)).resolves.toEqual({
    subject: "admin-1", scopes: new Set(["sportstrivia:read"]),
  });
  role.mockResolvedValueOnce({ role: "USER" });
  await expect(checkAccessToken(config, tokens.access_token)).resolves.toBeNull();
  await revokeToken(config, clientId, tokens.access_token);
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({
    where: expect.objectContaining({ clientId, resource: config.resource }),
    data: { revokedAt: expect.any(Date) },
  }));
});

test("rotates refresh tokens without allowing scope escalation and revokes on replay", async () => {
  const original = (await exchangeCode(config, request))!;
  lookup.mockResolvedValue({ ...grant(), refreshHash: sha256(original.refresh_token) });
  const refresh = { refresh: original.refresh_token, clientId };
  await expect(rotateRefresh(config, { ...refresh, scope: "sportstrivia:drafts" })).resolves.toBeNull();
  const rotated = (await rotateRefresh(config, refresh))!;
  expect(rotated.refresh_token).not.toBe(original.refresh_token);
  lookup.mockResolvedValue({ ...grant(), refreshHash: sha256(rotated.refresh_token) });
  await expect(rotateRefresh(config, refresh)).resolves.toBeNull();
  expect(update).toHaveBeenLastCalledWith({
    where: { id: "grant-1", revokedAt: null }, data: { revokedAt: expect.any(Date) },
  });
});
