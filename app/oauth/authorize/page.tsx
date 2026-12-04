import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { requireAdmin } from "@/lib/auth-helpers";
import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { firstPartyConfig, oauthPaths, parseAuthorization, randomToken, seal, sha256 } from "@/lib/autopilot/first-party-oauth";
import { analyticsScope, operationsScope, publishScope, quizWriteScope, writeScope } from "@/lib/autopilot/oauth-scopes";
import { decideMcpAccess } from "./actions";

export const dynamic = "force-dynamic";

export default async function AuthorizeMcpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const config = firstPartyConfig();
  if (!config) notFound();
  const requestHeaders = await headers();
  if (requestHeaders.get("host") !== new URL(config.issuer).host) notFound();
  const request = parseAuthorization(config, await searchParams);
  if (!request) {
    return <main className="mx-auto max-w-lg p-8">
      <h1 className="text-2xl font-bold">Invalid connector request</h1>
      <p className="mt-3">Start sign-in again from Codex or ChatGPT.</p>
    </main>;
  }

  let admin;
  try {
    admin = await requireAdmin();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      const callback = oauthPaths.authorize + "?" + new URLSearchParams(request);
      redirect("/auth/signin?callbackUrl=" + encodeURIComponent(callback));
    }
    if (error instanceof ForbiddenError) {
      return <main className="mx-auto max-w-lg p-8">
        <h1 className="text-2xl font-bold">Admin access required</h1>
        <p className="mt-3">Sign in with a Google account that has Sportstrivia admin access.</p>
      </main>;
    }
    throw error;
  }

  const fields = JSON.stringify(request);
  const intent = seal(config, "consent", [admin.id, sha256(fields), Date.now() + 5 * 60_000, randomToken()].join(":"));
  const scopes = request.scope.split(" ");
  return <main className="mx-auto max-w-lg space-y-5 p-8">
    <h1 className="text-2xl font-bold">Connect Sportstrivia Autopilot</h1>
    <p>{admin.email || "Your admin account"} is being asked to grant access.</p>
    <ul className="list-disc space-y-1 pl-5">
      {scopes.includes("sportstrivia:read") && <li>Search and read quizzes and review batches.</li>}
      {scopes.includes(writeScope) && <li>Create and edit unpublished drafts, SEO and cover art.</li>}
      {scopes.includes(quizWriteScope) && <li>Create, generate, validate, and edit quiz drafts without social publishing.</li>}
      {scopes.includes(publishScope) && <li>Publish, unpublish, or schedule website quizzes.</li>}
      {scopes.includes(analyticsScope) && <li>Read quiz and search analytics.</li>}
      {scopes.includes(operationsScope) && <li>Read system, Autopilot, and job health.</li>}
    </ul>
    <p className="break-all text-sm">Return to {request.redirect_uri}</p>
    <form action={decideMcpAccess} className="flex gap-3">
      <input type="hidden" name="request" value={fields} />
      <input type="hidden" name="intent" value={intent} />
      <button className="rounded border px-4 py-2" name="decision" value="deny">Deny</button>
      <button className="rounded bg-primary px-4 py-2 text-primary-foreground" name="decision" value="approve">Allow access</button>
    </form>
  </main>;
}
