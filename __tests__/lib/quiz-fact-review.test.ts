/** @jest-environment node */
import { prisma } from "@/lib/db";
import { validateQuiz } from "@/lib/autopilot/mcp-tools";

jest.mock("@/lib/db", () => ({ prisma: { quiz: { findUnique: jest.fn() } } }));
jest.mock("@/lib/services/restore-lock.service", () => ({ assertRestoreUnlocked: jest.fn() }));

const draft = {
  id: "quiz", title: "Cup", questionSelectionMode: "FIXED", playMode: "STANDARD",
  questionPool: [1, 2, 3].map(i => ({ id: "pool" + i, question: {
    id: "q" + i, questionText: "Question " + i, type: "MULTIPLE_CHOICE",
    answers: [{ answerText: "Yes", isCorrect: true }, { answerText: "No", isCorrect: false }],
  } })),
};
const source = "https://example.test/record";
const checks = draft.questionPool.map(({ id }) => ({ questionId: id, verdict: "supported", sources: [source], note: "record" }));
const read = prisma.quiz.findUnique as jest.Mock;
const review = () => validateQuiz({ quizId: draft.id, factCheck: true });
const original = process.env;
let provider: jest.SpyInstance;
beforeEach(() => {
  process.env = { ...original, SPORTSTRIVIA_FACT_CHECK_MODEL: "fixture", OPENAI_API_KEY: "fixture" };
  read.mockReset().mockResolvedValue(draft);
  provider = jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
});
afterEach(() => { process.env = original; jest.restoreAllMocks(); });

function reply(items: readonly unknown[] = checks, status = "completed") {
  provider.mockResolvedValueOnce(new Response(JSON.stringify({ status, output: [
    { type: "web_search_call", action: { sources: [{ url: source }] } },
    { type: "message", content: [{ type: "output_text", text: JSON.stringify({ checks: items }) }] },
  ] })));
}

test("structural checks stay independent of provider availability", async () => {
  expect(await validateQuiz({ quizId: draft.id, factCheck: false })).toMatchObject({ valid: true });
  expect(provider).not.toHaveBeenCalled();
  expect(await review()).toMatchObject({ valid: false, factCheck: { status: "manual_review" } });
});

test.each([
  ["missing", checks.slice(1)], ["duplicate", [checks[0], checks[0], checks[2]]],
  ["unsupported citation", [{ ...checks[0], sources: ["https://example.test/unused"] }, ...checks.slice(1)]],
  ["unverified", [{ ...checks[0], verdict: "unverified" }, ...checks.slice(1)]],
  ["contradiction", [{ ...checks[0], verdict: "contradicted" }, ...checks.slice(1)]],
] as const)("fails requested verification for %s", async (_, items) => {
  reply([...items]);
  expect(await review()).toMatchObject({ valid: false, errors: [expect.any(String)] });
});

test("only completed reports with retrieved evidence pass", async () => {
  reply(checks, "incomplete");
  expect(await review()).toMatchObject({ valid: false });
  reply();
  expect(await review()).toMatchObject({ valid: true, errors: [], factCheck: { checks } });
});

test("discards results for a draft edited during research", async () => {
  read.mockResolvedValueOnce(draft).mockResolvedValueOnce({ ...draft, title: "Changed" });
  reply();
  await expect(review()).rejects.toThrow(/changed/i);
});
