import { acceptsOAuthRequest, firstPartyConfig, oauthError, oauthJson, readOAuthBody, unseal } from "@/lib/autopilot/first-party-oauth";
import { revokeToken } from "@/lib/autopilot/oauth-grants";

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
  const token = form.get("token");
  if (!token) return oauthError("invalid_request");
  try {
    await revokeToken(config, clientId, token);
    return oauthJson({});
  } catch {
    return oauthError("temporarily_unavailable", 503);
  }
}
