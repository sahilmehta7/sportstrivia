import { firstPartyConfig, oauthJson, oauthPaths } from "@/lib/autopilot/first-party-oauth";
import { mcpScopes } from "@/lib/autopilot/oauth-scopes";

export function GET(request: Request) {
  const config = firstPartyConfig();
  if (!config || new URL(request.url).origin !== config.issuer) return new Response(null, { status: 404 });
  return oauthJson({
    issuer: config.issuer,
    authorization_endpoint: config.issuer + oauthPaths.authorize,
    token_endpoint: config.issuer + oauthPaths.token,
    registration_endpoint: config.issuer + oauthPaths.register,
    revocation_endpoint: config.issuer + oauthPaths.revoke,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: mcpScopes,
    authorization_response_iss_parameter_supported: true,
  });
}
