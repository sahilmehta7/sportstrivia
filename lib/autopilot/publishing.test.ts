/**
 * @jest-environment node
 */
import { metricoolPublisher, signedReel } from "./publishing";

const mockGetBucket = jest.fn();
const mockFrom = jest.fn();
jest.mock("@/lib/supabase", () => ({
  getSupabaseServiceRoleClient: () => ({ storage: { getBucket: mockGetBucket, from: mockFrom } }),
}));

beforeEach(() => {
  jest.replaceProperty(process, "env", {
    ...process.env,
    SPORTSTRIVIA_METRICOOL_BRAND_ID: "21",
    SPORTSTRIVIA_INSTAGRAM_HANDLE: "sportstrivia_test",
    SPORTSTRIVIA_METRICOOL_USER_ID: "44",
    SPORTSTRIVIA_METRICOOL_TOKEN: "fake-test-token",
    SPORTSTRIVIA_REEL_BUCKET: "previews",
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  mockGetBucket.mockReset();
  mockFrom.mockReset();
});

test("a public bucket is rejected before minting a media URL", async () => {
  mockGetBucket.mockResolvedValue({ data: { public: true }, error: null });
  await expect(signedReel("batch/preview.mp4", 600)).rejects.toThrow("private bucket");
  expect(mockFrom).not.toHaveBeenCalled();
});

test("a brand whose Instagram handle changed is rejected", async () => {
  const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({
    data: [{ id: 21, networksData: { instagramData: "other_handle" } }],
  }));
  await expect(metricoolPublisher("21:sportstrivia_test")).rejects.toThrow("did not match");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test.each([true, false])("keeps the remote post ID with media confirmed=%s", async confirmed => {
  const media = "https://media.example.com/reel.mp4";
  const fetchMock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(Response.json({ data: [{ id: 21, networksData: { instagramData: "sportstrivia_test" } }] }))
    .mockResolvedValueOnce(Response.json({
      data: { id: 56, media: confirmed ? [media] : [], providers: [{ network: "instagram" }] },
    }));
  const publisher = await metricoolPublisher("21:sportstrivia_test");
  expect(await publisher.schedule(new Date("2026-12-06T12:00:00.000Z"), "Quiz", media))
    .toEqual({ id: "56", confirmed });
  const options = fetchMock.mock.calls[1]?.[1];
  expect(JSON.parse(String(options?.body)).publicationDate)
    .toEqual({ dateTime: "2026-12-06T17:30:00", timezone: "Asia/Kolkata" });
});
