"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth-helpers";
import { authorizationRedirect, firstPartyConfig, parseAuthorization, sha256, unseal } from "@/lib/autopilot/first-party-oauth";
import { issueCode } from "@/lib/autopilot/oauth-grants";

export async function decideMcpAccess(form: FormData) {
  const config = firstPartyConfig();
  if (!config) throw new Error("Connector sign-in is unavailable.");
  const user = await requireAdmin();
  const fields = form.get("request"), signature = form.get("intent");
  if (typeof fields !== "string" || fields.length > 5000 || typeof signature !== "string") {
    throw new Error("Invalid authorization request. Restart sign-in.");
  }
  const intent = unseal(config, "consent", signature);
  const [owner, digest, expiry, nonce] = intent?.split(":") ?? [];
  if (owner !== user.id || digest !== sha256(fields) || !nonce || !expiry || !Number.isSafeInteger(Number(expiry)) || Number(expiry) <= Date.now()) {
    throw new Error("Authorization request expired. Restart sign-in.");
  }
  const request = parseAuthorization(config, JSON.parse(fields));
  if (!request) throw new Error("Invalid authorization request. Restart sign-in.");

  const decision = form.get("decision");
  if (decision === "deny") redirect(authorizationRedirect(config, request, { error: "access_denied" }));
  if (decision !== "approve") throw new Error("Choose whether to allow the connection.");
  const code = await issueCode(config, request, user.id, signature);
  redirect(authorizationRedirect(config, request, { code }));
}
