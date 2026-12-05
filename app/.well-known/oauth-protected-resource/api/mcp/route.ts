import { oauthConfig } from "@/lib/autopilot/oauth";
import { mcpScopes } from "@/lib/autopilot/oauth-scopes";

export function GET() {
  const config = oauthConfig();
  if (!config) return new Response(null, { status: 404 });
  return Response.json({
    resource: config.resource,
    authorization_servers: [config.issuer],
    scopes_supported: mcpScopes,
    bearer_methods_supported: ["header"],
  }, { headers: { "Cache-Control": "no-store" } });
}
