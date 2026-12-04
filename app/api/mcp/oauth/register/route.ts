import { acceptsOAuthRequest, firstPartyConfig, oauthError, oauthJson, readOAuthBody, registerClient } from "@/lib/autopilot/first-party-oauth";

export async function POST(request: Request) {
  const config = firstPartyConfig();
  if (!config) return new Response(null, { status: 404 });
  if (!acceptsOAuthRequest(request, config)) return oauthError("invalid_request", 403);
  try {
    const body = await readOAuthBody(request, "application/json");
    const client = body ? registerClient(config, JSON.parse(body)) : null;
    return client ? oauthJson(client, 201) : oauthError("invalid_client_metadata");
  } catch {
    return oauthError("invalid_client_metadata");
  }
}
