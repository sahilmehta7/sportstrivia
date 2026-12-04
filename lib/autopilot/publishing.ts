import { z } from "zod";
import { getSupabaseServiceRoleClient } from "@/lib/supabase";

export function instagramDestination() {
  const brand = process.env.SPORTSTRIVIA_METRICOOL_BRAND_ID;
  const handle = process.env.SPORTSTRIVIA_INSTAGRAM_HANDLE?.replace(/^@/, "").toLowerCase();
  if (!brand || !/^\d+$/.test(brand) || !handle || !/^[a-z0-9_.]{1,30}$/.test(handle)) return null;
  return { brand, handle, key: brand + ":" + handle };
}

export async function privateReelBucket() {
  const bucket = process.env.SPORTSTRIVIA_REEL_BUCKET;
  if (!bucket) throw new Error("Private Reel bucket is missing.");
  const { storage } = getSupabaseServiceRoleClient();
  const { data, error } = await storage.getBucket(bucket);
  if (error || !data || data.public !== false) throw new Error("Reel storage must be a private bucket.");
  return { bucket, storage };
}

export async function signedReel(key: string, seconds: number) {
  const { bucket, storage } = await privateReelBucket();
  const { data, error } = await storage.from(bucket).createSignedUrl(key, seconds);
  if (error || !data) throw new Error("Could not sign the Reel preview.");
  return data.signedUrl;
}

const profileSchema = z.object({
  data: z.array(z.unknown()),
});

export async function metricoolPublisher(expected: string) {
  const target = instagramDestination();
  const token = process.env.SPORTSTRIVIA_METRICOOL_TOKEN;
  const userId = process.env.SPORTSTRIVIA_METRICOOL_USER_ID;
  if (!target || target.key !== expected || !token || !userId || !/^\d+$/.test(userId)) {
    throw new Error("The approved Instagram destination is unavailable.");
  }
  const request = async (path: string, options?: { body?: unknown; query?: Record<string, string>; timeout?: number }) => {
    const body = options?.body;
    const url = new URL("https://app.metricool.com/api" + path);
    url.searchParams.set("userId", userId);
    url.searchParams.set("blogId", target.brand);
    for (const [name, value] of Object.entries(options?.query ?? {})) url.searchParams.set(name, value);
    return fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "X-Mc-Auth": token, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(options?.timeout ?? 45000),
      cache: "no-store",
    });
  };
  const brands = await request("/admin/simpleProfiles");
  if (!brands.ok) throw new Error("Metricool could not verify the Instagram brand.");
  const parsed = profileSchema.safeParse(await brands.json());
  const profile = z.object({
    id: z.coerce.string(),
    networksData: z.object({ instagramData: z.string().nullish() }).nullish(),
  });
  const brandsForAccount = parsed.success ? parsed.data.data : [];
  const brand = brandsForAccount.flatMap(entry => {
    const result = profile.safeParse(entry);
    return result.success ? [result.data] : [];
  }).find(entry => entry.id === target.brand);
  if (!brand || brand.networksData?.instagramData?.replace(/^@/, "").toLowerCase() !== target.handle) {
    throw new Error("The connected Instagram account did not match the approved destination.");
  }
  return {
    async normalizeMedia(media: string) {
      const normalized = await request("/actions/normalize/image/url", {
        query: { url: media, folder: "PLANNER" }, timeout: 180000,
      });
      if (!normalized.ok) throw new Error("Metricool could not copy the Reel.");
      const link = new URL((await normalized.text()).trim());
      if (link.protocol !== "https:" || link.username || link.password || link.href === media) {
        throw new Error("Metricool did not return a hosted media URL.");
      }
      return link.href;
    },
    async schedule(at: Date, caption: string, media: string) {
      // Metricool takes a planner wall-clock time and an IANA time zone.
      const india = new Date(at.getTime() + 330 * 60000).toISOString().slice(0, 19);
      const response = await request("/v2/scheduler/posts", { body: {
        publicationDate: { dateTime: india, timezone: "Asia/Kolkata" },
        text: caption,
        media: [media],
        providers: [{ network: "instagram" }],
        autoPublish: true,
        draft: false,
        saveExternalMediaFiles: false,
        instagramData: { type: "REEL", autoPublish: true, showReelOnFeed: true },
      } });
      if (!response.ok) throw new Error("Metricool scheduling needs reconciliation before retry.");
      const body = await response.json();
      const receipt = z.object({ data: z.object({ id: z.coerce.string().regex(/^\d+$/) }) }).safeParse(body);
      if (!receipt.success) throw new Error("Metricool did not return a verifiable post ID.");
      const details = z.object({ data: z.object({
        media: z.array(z.string()),
        providers: z.array(z.object({ network: z.string() })),
      }) }).safeParse(body);
      return {
        id: receipt.data.data.id,
        confirmed: details.success && details.data.data.media.includes(media) &&
          details.data.data.providers.length === 1 &&
          details.data.data.providers[0]?.network.toLowerCase() === "instagram",
      };
    },
    async status(postId: string) {
      if (!/^\d+$/.test(postId)) throw new Error("Bad Metricool post ID.");
      const response = await request("/v2/scheduler/posts/" + postId);
      if (!response.ok) throw new Error("Metricool status could not be refreshed.");
      const details = z.object({ data: z.object({ providers: z.array(z.object({
        network: z.string(),
        status: z.string().optional(),
        publicUrl: z.string().optional().nullable(),
      })) }) }).parse(await response.json());
      return details.data.providers.find(provider => provider.network.toLowerCase() === "instagram");
    },
  };
}
