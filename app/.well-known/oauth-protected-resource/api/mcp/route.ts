import { oauthConfig, readScope, writeScope } from "@/lib/autopilot/oauth";

export function GET() {
  const config = oauthConfig();
  if (!config) return new Response(null, { status: 404 });
  return Response.json({
    resource: config.resource,
    authorization_servers: [config.issuer],
    scopes_supported: [readScope, writeScope],
    bearer_methods_supported: ["header"],
  }, { headers: { "Cache-Control": "no-store" } });
}
