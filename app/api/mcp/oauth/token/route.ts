import { acceptsOAuthRequest, firstPartyConfig, oauthError, oauthJson, readOAuthBody, unseal } from "@/lib/autopilot/first-party-oauth";
import { exchangeCode, rotateRefresh } from "@/lib/autopilot/oauth-grants";

export async function POST(request: Request) {
  const config = firstPartyConfig();
  if (!config) return new Response(null, { status: 404 });
  if (!acceptsOAuthRequest(request, config)) return oauthError("invalid_request", 403);
  let form: URLSearchParams;
  try {
    const body = await readOAuthBody(request, "application/x-www-form-urlencoded");
    if (!body) return oauthError("invalid_request");
    form = new URLSearchParams(body);
    if ([...form.keys()].some(key => form.getAll(key).length > 1)) return oauthError("invalid_request");
  } catch {
    return oauthError("invalid_request");
  }

  const clientId = form.get("client_id") ?? "";
  if (request.headers.has("authorization") || form.has("client_secret") || !unseal(config, "client", clientId)) {
    return oauthError("invalid_client", 401);
  }
  const grantType = form.get("grant_type");
  try {
    if (grantType === "authorization_code") {
      const code = form.get("code"), redirectUri = form.get("redirect_uri"), verifier = form.get("code_verifier"), resource = form.get("resource");
      if (!code || !redirectUri || !verifier || !resource) return oauthError("invalid_request");
      if (resource !== config.resource) return oauthError("invalid_target");
      const result = await exchangeCode(config, { code, clientId, redirectUri, verifier, resource });
      return result ? oauthJson(result) : oauthError("invalid_grant");
    }
    if (grantType === "refresh_token") {
      const refresh = form.get("refresh_token");
      const resource = form.get("resource") ?? undefined;
      if (!refresh) return oauthError("invalid_request");
      if (resource !== undefined && resource !== config.resource) return oauthError("invalid_target");
      const result = await rotateRefresh(config, { refresh, clientId, resource, scope: form.get("scope") ?? undefined });
      return result ? oauthJson(result) : oauthError("invalid_grant");
    }
    return oauthError("unsupported_grant_type");
  } catch {
    return oauthError("temporarily_unavailable", 503);
  }
}
