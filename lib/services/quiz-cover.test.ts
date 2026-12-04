/** @jest-environment node */
import sharp from "sharp";
import { storeQuizCover } from "./quiz-cover.service";

const mockUpload = jest.fn();
jest.mock("@/lib/db", () => ({ prisma: {} }));
jest.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  QUIZ_IMAGES_BUCKET: "quiz-images",
  getSupabaseClient: () => ({ storage: { from: () => ({
    upload: mockUpload,
    getPublicUrl: (path: string) => ({ data: { publicUrl: "https://example.com/" + path } }),
  }) } }),
}));

beforeEach(() => {
  mockUpload.mockReset().mockResolvedValue({ error: null });
});

test("stores any supported cover aspect ratio as a 1280 by 720 WebP", async () => {
  const square = await sharp({ create: { width: 100, height: 100, channels: 3, background: "#2a5eff" } })
    .png().toBuffer();
  const { url, path } = await storeQuizCover("quiz123456789", square);
  expect(url).toMatch(/^https:\/\/example\.com\/quizzes\/quiz123456789\/cover-.+\.webp$/);
  expect(url).toBe("https://example.com/" + path);
  const uploaded = mockUpload.mock.calls[0][1] as Buffer;
  expect(await sharp(uploaded).metadata()).toMatchObject({ width: 1280, height: 720, format: "webp" });
});

test("rejects vector uploads before any storage write", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>');
  await expect(storeQuizCover("quiz123456789", svg)).rejects.toThrow("still JPEG");
  expect(mockUpload).not.toHaveBeenCalled();
});
