import { prisma } from "@/lib/db";
import { type AuthorizationRequest, type FirstPartyConfig, codeForConsent, randomToken, readScopes, seal, sha256, unseal } from "./first-party-oauth";

const accessLifetimeSeconds = 3600;
const refreshLifetimeMs = 30 * 24 * 60 * 60_000;

async function stillAdmin(ownerId: string) {
  const user = await prisma.user.findUnique({ where: { id: ownerId }, select: { role: true } });
  return user?.role === "ADMIN";
}

export async function issueCode(config: FirstPartyConfig, request: AuthorizationRequest, ownerId: string, intent: string) {
  const code = codeForConsent(config, intent);
  const codeHash = sha256(code);
  const now = new Date();
  // Duplicate consent submissions reuse the same one-use code without extending its lifetime.
  await prisma.sportstriviaOAuthGrant.upsert({
    where: { codeHash },
    update: {},
    create: {
      ownerId, clientId: request.client_id, redirectUri: request.redirect_uri,
      resource: request.resource, scope: request.scope, challenge: request.code_challenge,
      codeHash, codeExpiresAt: new Date(now.getTime() + 120_000),
    },
  });
  return code;
}

function generateTokens(config: FirstPartyConfig, id: string, scope: string, now: Date) {
  const access = "st_at_" + randomToken();
  const refresh = seal(config, "refresh", id + ":" + randomToken());
  return {
    response: {
      access_token: access, token_type: "Bearer", expires_in: accessLifetimeSeconds,
      refresh_token: refresh, scope,
    },
    data: {
      accessHash: sha256(access), accessExpiresAt: new Date(now.getTime() + accessLifetimeSeconds * 1000),
      refreshHash: sha256(refresh), scope,
    },
  };
}

export async function exchangeCode(config: FirstPartyConfig, input: {
  code: string; clientId: string; redirectUri: string; verifier: string; resource: string;
}) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(input.verifier) ||
      input.resource !== config.resource) return null;
  const now = new Date();
  const grant = await prisma.sportstriviaOAuthGrant.findUnique({ where: { codeHash: sha256(input.code) } });
  if (!grant || grant.revokedAt || grant.codeUsedAt || grant.codeExpiresAt <= now ||
      grant.clientId !== input.clientId || grant.redirectUri !== input.redirectUri || grant.resource !== config.resource ||
      grant.challenge !== sha256(input.verifier) || !await stillAdmin(grant.ownerId)) return null;
  const { response, data } = generateTokens(config, grant.id, grant.scope, now);
  const saved = await prisma.sportstriviaOAuthGrant.updateMany({
    where: { id: grant.id, revokedAt: null, codeUsedAt: null, codeExpiresAt: { gt: now } },
    data: { ...data, codeUsedAt: now, refreshExpiresAt: new Date(now.getTime() + refreshLifetimeMs) },
  });
  return saved.count === 1 ? response : null;
}

export async function rotateRefresh(config: FirstPartyConfig, input: {
  refresh: string; clientId: string; resource?: string; scope?: string;
}) {
  const refreshState = unseal(config, "refresh", input.refresh);
  if (!refreshState || (input.resource !== undefined && input.resource !== config.resource)) return null;
  const grantId = refreshState.split(":")[0];
  const now = new Date();
  const grant = await prisma.sportstriviaOAuthGrant.findUnique({ where: { id: grantId } });
  if (!grant || grant.revokedAt || !grant.refreshExpiresAt || grant.refreshExpiresAt <= now ||
      grant.clientId !== input.clientId || grant.resource !== config.resource) return null;
  const presentedHash = sha256(input.refresh);
  if (grant.refreshHash !== presentedHash) {
    // A replay has a valid server signature. Revoke the token family.
    await prisma.sportstriviaOAuthGrant.updateMany({ where: { id: grantId, revokedAt: null }, data: { revokedAt: now } });
    return null;
  }
  if (!await stillAdmin(grant.ownerId)) return null;
  const scopes = readScopes(input.scope ?? grant.scope);
  if (!scopes?.every(scope => grant.scope.split(" ").includes(scope))) return null;
  const { response, data } = generateTokens(config, grant.id, scopes.join(" "), now);
  const saved = await prisma.sportstriviaOAuthGrant.updateMany({
    where: { id: grant.id, revokedAt: null, refreshHash: presentedHash, refreshExpiresAt: { gt: now } },
    data,
  });
  return saved.count === 1 ? response : null;
}

export async function checkAccessToken(config: FirstPartyConfig, access: string) {
  if (!/^st_at_[A-Za-z0-9_-]{43}$/.test(access)) return null;
  const grant = await prisma.sportstriviaOAuthGrant.findUnique({ where: { accessHash: sha256(access) } });
  if (!grant?.accessExpiresAt || grant.revokedAt || grant.accessExpiresAt <= new Date() ||
      grant.resource !== config.resource || !unseal(config, "client", grant.clientId) ||
      !await stillAdmin(grant.ownerId)) return null;
  return { subject: grant.ownerId, scopes: new Set(readScopes(grant.scope) ?? []) };
}

export async function revokeToken(config: FirstPartyConfig, clientId: string, token: string) {
  const hash = sha256(token);
  await prisma.sportstriviaOAuthGrant.updateMany({
    where: { clientId, resource: config.resource, revokedAt: null, OR: [{ accessHash: hash }, { refreshHash: hash }] },
    data: { revokedAt: new Date() },
  });
}
