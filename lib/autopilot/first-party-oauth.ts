import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { mcpScopes, readScope } from "./oauth-scopes";

export const oauthPaths = {
  authorize: "/oauth/authorize",
  token: "/api/mcp/oauth/token",
  register: "/api/mcp/oauth/register",
  revoke: "/api/mcp/oauth/revoke",
};

export function firstPartyConfig() {
  if (process.env.SPORTSTRIVIA_MCP_FIRST_PARTY_ENABLED !== "true") return null;
  const secret = process.env.SPORTSTRIVIA_MCP_SIGNING_SECRET || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  const raw = process.env.SPORTSTRIVIA_MCP_RESOURCE;
  if (!secret || Buffer.byteLength(secret) < 32 || !raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/api/mcp") return null;
    return { mode: "first-party" as const, issuer: url.origin, resource: url.href, secret };
  } catch {
    return null;
  }
}

export type FirstPartyConfig = NonNullable<ReturnType<typeof firstPartyConfig>>;

export function oauthJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });
}

export function oauthError(error: string, status = 400) {
  return oauthJson({ error }, status);
}

export function acceptsOAuthRequest(request: Request, config: FirstPartyConfig) {
  const origin = request.headers.get("origin");
  return new URL(request.url).origin === config.issuer &&
    (!origin || origin === config.issuer || origin === "https://chatgpt.com");
}

export async function readOAuthBody(request: Request, contentType: string) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== contentType) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let result = "", length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return result + decoder.decode();
    length += value.length;
    if (length > 8192) {
      await reader.cancel();
      return null;
    }
    result += decoder.decode(value, { stream: true });
  }
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

export function randomToken() {
  return randomBytes(32).toString("base64url");
}

function sign(config: FirstPartyConfig, purpose: string, value: string) {
  return createHmac("sha256", config.secret).update(JSON.stringify([purpose, config.issuer, config.resource, value])).digest("base64url");
}

export function codeForConsent(config: FirstPartyConfig, signedIntent: string) {
  return sign(config, "authorization-code", signedIntent);
}

export function seal(config: FirstPartyConfig, purpose: string, value: string) {
  const encoded = Buffer.from(value).toString("base64url");
  return encoded + "." + sign(config, purpose, encoded);
}

export function unseal(config: FirstPartyConfig, purpose: string, value: string) {
  if (value.length > 1024) return null;
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match || !timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(config, purpose, match[1])))) return null;
  return Buffer.from(match[1], "base64url").toString("utf8");
}

export function allowedRedirect(value: string) {
  if (value.length > 350) return false;
  try {
    const url = new URL(value);
    if (url.href !== value || url.username || url.password || url.hash || url.search) return false;
    if (url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname) && url.port) {
      return /^\/callback(?:\/[A-Za-z0-9_-]{1,100})?$/.test(url.pathname);
    }
    return url.origin === "https://chatgpt.com" && (url.pathname === "/connector_platform_oauth_redirect" ||
      /^\/connector\/oauth\/[A-Za-z0-9_-]{1,100}$/.test(url.pathname));
  } catch {
    return false;
  }
}

const clientRegistration = z.object({
  redirect_uris: z.array(z.string()).length(1),
  token_endpoint_auth_method: z.literal("none").default("none"),
  grant_types: z.array(z.enum(["authorization_code", "refresh_token"])).optional(),
  response_types: z.array(z.literal("code")).optional(),
});

export function registerClient(config: FirstPartyConfig, input: unknown) {
  const parsed = clientRegistration.safeParse(input);
  if (!parsed.success || !allowedRedirect(parsed.data.redirect_uris[0]) ||
      (parsed.data.grant_types && !parsed.data.grant_types.includes("authorization_code"))) return null;
  return {
    client_id: seal(config, "client", parsed.data.redirect_uris[0]),
    redirect_uris: parsed.data.redirect_uris,
    token_endpoint_auth_method: "none",
    grant_types: parsed.data.grant_types ?? ["authorization_code", "refresh_token"],
    response_types: ["code"],
  };
}

const authorizeSchema = z.object({
  response_type: z.literal("code"),
  client_id: z.string().min(1).max(1024),
  redirect_uri: z.string().min(1).max(350),
  resource: z.string().min(1).max(512),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal("S256"),
  state: z.string().min(1).max(1024),
  scope: z.string().max(256).default(readScope),
});

export function readScopes(scope: string) {
  const values = [...new Set(scope.trim().split(/\s+/))];
  return values.length && values.every(value => mcpScopes.includes(value)) ? values : null;
}

export function parseAuthorization(config: FirstPartyConfig, fields: Record<string, unknown>) {
  const parsed = authorizeSchema.safeParse(fields);
  if (!parsed.success) return null;
  const request = parsed.data;
  const redirect = unseal(config, "client", request.client_id);
  const scopes = readScopes(request.scope);
  if (request.resource !== config.resource || !redirect || redirect !== request.redirect_uri ||
      !allowedRedirect(redirect) || !scopes) return null;
  return { ...request, scope: scopes.join(" ") };
}

export type AuthorizationRequest = NonNullable<ReturnType<typeof parseAuthorization>>;

export function authorizationRedirect(config: FirstPartyConfig, request: AuthorizationRequest, response: { code: string } | { error: string }) {
  const url = new URL(request.redirect_uri);
  for (const [key, value] of Object.entries(response)) url.searchParams.set(key, value);
  url.searchParams.set("state", request.state);
  url.searchParams.set("iss", config.issuer);
  return url.href;
}
