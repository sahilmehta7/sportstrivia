/** @jest-environment node */
import { prisma } from "@/lib/db";
import { hashContent, quizRevisionHash } from "./batches";
import { decodeQuizCover, editQuizQuestions, updateQuizCover, updateQuizSeo } from "./quiz-editor";

jest.mock("@/lib/db", () => ({ prisma: {
  $transaction: jest.fn(),
  quiz: {}, autopilotBatch: {},
  appSettings: { findUnique: jest.fn().mockResolvedValue(null) },
} }));
jest.mock("@/lib/services/restore-lock.service", () => ({ assertRestoreUnlocked: jest.fn() }));
const mockStoreCover = jest.fn();
const mockRemoveCover = jest.fn();
jest.mock("@/lib/services/quiz-cover.service", () => ({
  maxQuizCoverBytes: 2 * 1024 * 1024,
  storeQuizCover: (...args: unknown[]) => mockStoreCover(...args),
  removeUnattachedQuizCover: (...args: unknown[]) => mockRemoveCover(...args),
}));

const quizId = "quiz123456789";
const poolId = "pool123456789";
const fixture = {
  id: quizId, status: "DRAFT", isPublished: false, playMode: "STANDARD", questionSelectionMode: "FIXED",
  questionPool: [{ id: poolId, question: { id: "shared-question", type: "MULTIPLE_CHOICE", questionText: "Old question?",
    answers: [{ answerText: "A", isCorrect: true, displayOrder: 0 }, { answerText: "B", isCorrect: false, displayOrder: 1 }],
  } }],
};
const tx = {
  quiz: { findUnique: jest.fn(), update: jest.fn() },
  autopilotBatch: { findUnique: jest.fn(), update: jest.fn() },
  question: { create: jest.fn() },
  quizQuestionPool: { update: jest.fn() },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(process, "env", { ...process.env, SPORTSTRIVIA_AUTOPILOT_ENABLED: "true" });
  tx.quiz.findUnique.mockResolvedValue(fixture);
  tx.autopilotBatch.findUnique.mockResolvedValue({ id: "batch", status: "REVIEW", sitePublishedAt: null });
  tx.question.create.mockResolvedValue({ id: "replacement" });
  (prisma.$transaction as jest.Mock).mockImplementation(fn => fn(tx));
});
afterEach(() => jest.restoreAllMocks());

test("clones a shared question and changes only the selected pool entry", async () => {
  await editQuizQuestions({ quizId, contentHash: hashContent(fixture), questions: [{ poolId, text: "New question?" }] });
  expect(tx.question.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ questionText: "New question?" }),
  }));
  expect(tx.quizQuestionPool.update).toHaveBeenCalledWith({ where: { id: poolId }, data: { questionId: "replacement" } });
  expect(tx.autopilotBatch.update).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ status: "QUEUED", contentHash: null, previewKey: null }),
  }));
});

test("rejects stale revisions and approved batches before writing", async () => {
  await expect(updateQuizSeo({ quizId, contentHash: "stale", seoTitle: "Sports" })).rejects.toThrow("changed");
  tx.autopilotBatch.findUnique.mockResolvedValue({ status: "APPROVED", sitePublishedAt: null });
  await expect(updateQuizSeo({ quizId, contentHash: hashContent(fixture), seoTitle: "Sports" }))
    .rejects.toThrow("without an approval");
  expect(tx.quiz.update).not.toHaveBeenCalled();
});

test("updates only supplied SEO fields and supports a normal website draft", async () => {
  delete process.env.SPORTSTRIVIA_AUTOPILOT_ENABLED;
  tx.autopilotBatch.findUnique.mockResolvedValue(null);
  await updateQuizSeo({ quizId, contentHash: hashContent(fixture), seoDescription: null });
  expect(tx.quiz.update).toHaveBeenCalledWith({ where: { id: quizId }, data: { seoDescription: null } });
  expect(tx.autopilotBatch.update).not.toHaveBeenCalled();
});

test("accepts canonical base64 and rejects a data URL or malformed padding", () => {
  expect(decodeQuizCover("aGVsbG8=").toString()).toBe("hello");
  expect(() => decodeQuizCover("data:image/png;base64,aGVsbG8=")).toThrow();
  expect(() => decodeQuizCover("aGVsbG8===")).toThrow();
});

test("editor revision is stable across play activity and changes when quiz content changes", () => {
  const quiz = {
    ...fixture, updatedAt: new Date(0), totalReviews: 2, averageRating: 3,
    questionPool: [{ ...fixture.questionPool[0], question: {
      ...fixture.questionPool[0].question, updatedAt: new Date(0), timesAnswered: 1, timesCorrect: 1,
    } }],
  } as unknown as Parameters<typeof quizRevisionHash>[0];
  const played = {
    ...quiz, updatedAt: new Date(1000), totalReviews: 10, averageRating: 5,
    questionPool: [{ ...quiz.questionPool[0], question: {
      ...quiz.questionPool[0].question, updatedAt: new Date(1000), timesAnswered: 10, timesCorrect: 8,
    } }],
  };
  expect(quizRevisionHash(played)).toBe(quizRevisionHash(quiz));
  expect(quizRevisionHash({ ...quiz, seoTitle: "Edited SEO" })).not.toBe(quizRevisionHash(quiz));
});

test("removes an uploaded cover if the final save finds a newer draft", async () => {
  mockStoreCover.mockResolvedValue({ path: "cover.webp", url: "https://example.com/cover.webp" });
  tx.quiz.findUnique.mockResolvedValueOnce(fixture).mockResolvedValueOnce(fixture)
    .mockResolvedValueOnce({ ...fixture, title: "Concurrent edit" });
  Object.assign(prisma.quiz, tx.quiz);
  Object.assign(prisma.autopilotBatch, tx.autopilotBatch);
  await expect(updateQuizCover({ quizId, contentHash: hashContent(fixture) }, "aGVsbG8=")).rejects.toThrow("changed");
  expect(mockRemoveCover).toHaveBeenCalledWith("cover.webp");
  expect(tx.quiz.update).not.toHaveBeenCalled();
});
