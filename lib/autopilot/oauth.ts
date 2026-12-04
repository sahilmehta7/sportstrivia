import { z } from "zod";

import { firstPartyConfig } from "./first-party-oauth";

export { analyticsScope, operationsScope, publishScope, quizWriteScope, readScope, writeScope } from "./oauth-scopes";
const tokenSchema = z.object({
  active: z.literal(true),
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number(),
  sub: z.string().min(1),
  scope: z.string(),
  client_id: z.string().min(1),
});

function httpsUrl(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.hash && !url.search
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function oauthConfig() {
  if (process.env.SPORTSTRIVIA_MCP_FIRST_PARTY_ENABLED === "true") return firstPartyConfig();
  const resource = httpsUrl(process.env.SPORTSTRIVIA_MCP_RESOURCE);
  const issuerRaw = process.env.SPORTSTRIVIA_MCP_ISSUER;
  const introspectionUrl = httpsUrl(process.env.SPORTSTRIVIA_MCP_INTROSPECTION_URL);
  const clientId = process.env.SPORTSTRIVIA_MCP_INTROSPECTION_CLIENT_ID;
  const secret = process.env.SPORTSTRIVIA_MCP_INTROSPECTION_SECRET;
  const owner = process.env.SPORTSTRIVIA_MCP_OWNER_SUB;
  const allowedClients = process.env.SPORTSTRIVIA_MCP_ALLOWED_CLIENT_IDS?.split(",")
    .map(value => value.trim()).filter(Boolean);
  if (!resource || new URL(resource).pathname !== "/api/mcp" || !issuerRaw || !httpsUrl(issuerRaw) || !introspectionUrl ||
      !clientId || !secret || !owner || !allowedClients?.length) return null;
  return { resource, issuer: issuerRaw, introspectionUrl, clientId, secret, owner, allowedClients };
}

export function resourceMetadataUrl(resource: string) {
  const url = new URL(resource);
  return new URL("/.well-known/oauth-protected-resource" + url.pathname, url.origin).href;
}

export async function authorizeMcp(request: Request, config: NonNullable<ReturnType<typeof oauthConfig>>) {
  const token = /^Bearer ([^\s,]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || token.length > 8192) return null;
  if ("mode" in config) {
    const { checkAccessToken } = await import("./oauth-grants");
    return checkAccessToken(config, token);
  }
  const encode = (value: string) => new URLSearchParams({ value }).toString().slice("value=".length);
  const credentials = Buffer.from(encode(config.clientId) + ":" + encode(config.secret)).toString("base64");
  const response = await fetch(config.introspectionUrl, {
    method: "POST",
    headers: { Authorization: "Basic " + credentials, Accept: "application/json" },
    body: new URLSearchParams({ token, token_type_hint: "access_token" }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Token verification unavailable");
  const parsed = tokenSchema.safeParse(await response.json());
  if (!parsed.success) return null;
  const claims = parsed.data;
  if (claims.iss !== config.issuer || ![claims.aud].flat().includes(config.resource) ||
      claims.exp <= Math.floor(Date.now() / 1000) || claims.sub !== config.owner ||
      !config.allowedClients.includes(claims.client_id)) return null;
  return { subject: claims.sub, scopes: new Set(claims.scope.split(/\s+/)) };
}
