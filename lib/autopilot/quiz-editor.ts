import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError, BadRequestError, ConflictError, NotFoundError } from "@/lib/errors";
import { assertRestoreUnlocked } from "@/lib/services/restore-lock.service";
import { generateQuizCover, maxQuizCoverBytes, removeUnattachedQuizCover, storeQuizCover } from "@/lib/services/quiz-cover.service";
import { isAutopilotPaused, matchesQuizRevision, quizRevisionHash, quizRevisionInclude, readQuizRevision } from "./batches";

const entityId = z.string().regex(/^[a-z0-9]{10,40}$/);
const revision = {
  quizId: entityId,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
};

export const searchQuizzesSchema = z.object({
  query: z.string().trim().min(1).max(120).optional(),
  sport: z.string().trim().min(1).max(50).optional(),
  status: z.enum(["DRAFT", "REVIEW", "PUBLISHED", "ARCHIVED"]).optional(),
  offset: z.number().int().min(0).max(10_000).default(0),
  limit: z.number().int().min(1).max(30).default(15),
}).strict();
export const readQuizSchema = z.object({
  quizId: entityId,
  questionOffset: z.number().int().min(0).max(10_000).default(0),
}).strict();

const answer = z.object({ text: z.string().trim().min(1).max(250), isCorrect: z.boolean() }).strict();
const question = z.object({
  poolId: entityId,
  text: z.string().trim().min(1).max(400).optional(),
  hint: z.string().trim().min(1).max(400).nullable().optional(),
  explanation: z.string().trim().min(1).max(1200).nullable().optional(),
  answers: z.array(answer).min(2).max(4).optional(),
}).strict().refine(({ poolId: _id, ...edits }) => Object.keys(edits).length > 0, "Each question needs an edit.");
export const editQuestionsSchema = z.object({
  ...revision, questions: z.array(question).min(1).max(15),
}).strict();

export const updateSeoSchema = z.object({
  ...revision,
  seoTitle: z.string().trim().min(1).max(100).nullable().optional(),
  seoDescription: z.string().trim().min(1).max(160).nullable().optional(),
  seoKeywords: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
}).strict().refine(({ quizId: _id, contentHash: _hash, ...edits }) => Object.keys(edits).length > 0, "At least one SEO field is required.");

export const generateCoverSchema = z.object(revision).strict();
export const maxCoverBase64Length = Math.ceil(maxQuizCoverBytes / 3) * 4;
export const uploadCoverSchema = z.object({
  ...revision,
  imageBase64: z.string().min(4).max(maxCoverBase64Length),
}).strict();

function summary(quiz: {
  id: string; slug: string; title: string; description: string | null; sport: string | null;
  status: string; isPublished: boolean; playMode: string; difficulty: string; descriptionImageUrl: string | null;
}) {
  const { id, slug, title, description, sport, status, isPublished, playMode, difficulty, descriptionImageUrl } = quiz;
  return { quizId: id, slug, title, description, sport, status, isPublished, playMode, difficulty, coverUrl: descriptionImageUrl };
}

export async function searchQuizzes(input: z.infer<typeof searchQuizzesSchema>) {
  const { query, sport, status, offset, limit } = input;
  const quizzes = await prisma.quiz.findMany({
    where: {
      ...(query ? { OR: [{ title: { contains: query, mode: "insensitive" } }, { slug: { contains: query, mode: "insensitive" } }] } : {}),
      ...(sport ? { sport: { equals: sport, mode: "insensitive" } } : {}),
      ...(status ? { status } : {}),
    },
    orderBy: [{ title: "asc" }, { id: "asc" }],
    skip: offset,
    take: limit + 1,
    select: {
      id: true, slug: true, title: true, description: true, sport: true, status: true, isPublished: true,
      playMode: true, difficulty: true, descriptionImageUrl: true,
    },
  });
  return { quizzes: quizzes.slice(0, limit).map(summary), nextOffset: quizzes.length > limit ? offset + limit : null };
}

function isEditable(quiz: { status: string; isPublished: boolean }, batch: { status: string; sitePublishedAt: Date | null } | null) {
  return quiz.status === "DRAFT" && !quiz.isPublished &&
    (!batch || (!batch.sitePublishedAt && ["QUEUED", "PREPARING", "REVIEW"].includes(batch.status)));
}

export async function getQuiz(input: z.infer<typeof readQuizSchema>) {
  const { quizId, questionOffset } = input;
  const [quiz, batch] = await prisma.$transaction([
    // Read revision and workflow status from the same snapshot.
    prisma.quiz.findUnique({ where: { id: quizId }, include: quizRevisionInclude }),
    prisma.autopilotBatch.findUnique({
      where: { quizId }, select: { id: true, status: true, sitePublishedAt: true },
    }),
  ], { isolationLevel: "RepeatableRead" });
  if (!quiz) throw new NotFoundError("Quiz not found.");
  const end = questionOffset + 20;
  return {
    ...summary(quiz),
    contentHash: quizRevisionHash(quiz),
    batch: batch ? { id: batch.id, status: batch.status } : null,
    canEditDraft: isEditable(quiz, batch),
    questionSelectionMode: quiz.questionSelectionMode,
    seoTitle: quiz.seoTitle,
    seoDescription: quiz.seoDescription,
    seoKeywords: quiz.seoKeywords,
    questionCount: quiz.questionPool.length,
    nextQuestionOffset: quiz.questionPool.length > end ? end : null,
    questions: quiz.questionPool.slice(questionOffset, end).map(({ id, question }) => ({
      poolId: id, type: question.type, text: question.questionText, hint: question.hint,
      explanation: question.explanation, difficulty: question.difficulty,
      answers: [...question.answers].sort((a, b) => a.displayOrder - b.displayOrder)
        .map(({ answerText, isCorrect }) => ({ text: answerText, isCorrect })),
    })),
  };
}

type Revision = z.infer<typeof generateCoverSchema>;
type Quiz = NonNullable<Awaited<ReturnType<typeof readQuizRevision>>>;

async function assertEditorAvailable() {
  await assertRestoreUnlocked();
}

async function editableRevision(db: Pick<Prisma.TransactionClient, "quiz" | "autopilotBatch">, input: Revision) {
  const [quiz, batch] = await Promise.all([
    readQuizRevision(db, input.quizId),
    db.autopilotBatch.findUnique({
      where: { quizId: input.quizId }, select: { id: true, status: true, sitePublishedAt: true },
    }),
  ]);
  if (!quiz) throw new NotFoundError("Quiz not found.");
  if (!isEditable(quiz, batch)) {
    throw new ConflictError("Only unpublished drafts without an approval are editable.");
  }
  if (!matchesQuizRevision(quiz, input.contentHash)) {
    throw new ConflictError("The quiz changed. Read it again before editing.");
  }
  if (batch && await isAutopilotPaused()) throw new ConflictError("Autopilot is paused.");
  return { quiz, batch };
}

async function saveDraft(input: Revision, apply: (tx: Prisma.TransactionClient, quiz: Quiz) => Promise<unknown>) {
  await assertEditorAvailable();
  return prisma.$transaction(async tx => {
    const { quiz, batch } = await editableRevision(tx, input);
    await apply(tx, quiz);
    if (batch) {
      await tx.autopilotBatch.update({
        where: { id: batch.id },
        data: {
          status: "QUEUED", attempts: 0, claimUntil: null, contentHash: null, previewKey: null, factCheck: Prisma.DbNull,
          issue: null, approvedAt: null, approvedBy: null, caption: null, reelAt: null, destination: null,
        },
      });
    }
    const updated = await readQuizRevision(tx, input.quizId);
    if (!updated) throw new NotFoundError("Quiz not found.");
    return { quizId: quiz.id, contentHash: quizRevisionHash(updated), batchStatus: batch ? "QUEUED" : null };
  }, { isolationLevel: "Serializable", timeout: 15_000 });
}

export async function updateQuizSeo(input: z.infer<typeof updateSeoSchema>) {
  const { quizId, seoTitle, seoDescription, seoKeywords } = input;
  return saveDraft(input, tx => tx.quiz.update({
    where: { id: quizId },
    data: {
      ...(seoTitle === undefined ? {} : { seoTitle }),
      ...(seoDescription === undefined ? {} : { seoDescription }),
      ...(seoKeywords === undefined ? {} : { seoKeywords: [...new Set(seoKeywords)] }),
    },
  }));
}

const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

export async function editQuizQuestions(input: z.infer<typeof editQuestionsSchema>) {
  return saveDraft(input, async (tx, quiz) => {
    if (quiz.playMode !== "STANDARD" || quiz.questionSelectionMode !== "FIXED") {
      throw new BadRequestError("Question edits require a standard quiz with a fixed question pool.");
    }
    const edits = new Map(input.questions.map(edit => [edit.poolId, edit]));
    const poolIds = new Set(quiz.questionPool.map(row => row.id));
    if (edits.size !== input.questions.length || [...edits.keys()].some(id => !poolIds.has(id))) {
      throw new BadRequestError("Use each question pool ID at most once and only for the selected quiz.");
    }
    const resultingTexts = quiz.questionPool.map(({ id, question }) => normalize(edits.get(id)?.text ?? question.questionText));
    if (new Set(resultingTexts).size !== resultingTexts.length) {
      throw new BadRequestError("The draft contains duplicate question text.");
    }
    for (const { id, question: old } of quiz.questionPool) {
      const edit = edits.get(id);
      if (!edit) continue;
      if (old.type !== "MULTIPLE_CHOICE") throw new BadRequestError("Only multiple-choice questions can be edited here.");
      const oldAnswers = [...old.answers].sort((a, b) => a.displayOrder - b.displayOrder);
      const answers = edit.answers
        ? edit.answers.map((entry, index) => ({ answerText: entry.text, isCorrect: entry.isCorrect, displayOrder: index }))
        : oldAnswers.map(({ answerText, answerImageUrl, answerVideoUrl, answerAudioUrl, isCorrect, displayOrder }) =>
          ({ answerText, answerImageUrl, answerVideoUrl, answerAudioUrl, isCorrect, displayOrder }));
      if (new Set(answers.map(item => normalize(item.answerText))).size !== answers.length ||
          answers.filter(item => item.isCorrect).length !== 1) {
        throw new BadRequestError("Choices must be unique and exactly one must be correct.");
      }

      // Clone rather than overwrite a question that may be in another quiz or an attempt.
      const replacement = await tx.question.create({
        data: {
          topicId: old.topicId, type: old.type, difficulty: old.difficulty,
          questionText: edit.text ?? old.questionText, hint: edit.hint === undefined ? old.hint : edit.hint,
          explanation: edit.explanation === undefined ? old.explanation : edit.explanation,
          questionImageUrl: old.questionImageUrl, questionVideoUrl: old.questionVideoUrl,
          questionAudioUrl: old.questionAudioUrl, explanationImageUrl: old.explanationImageUrl,
          explanationVideoUrl: old.explanationVideoUrl, timeLimit: old.timeLimit,
          randomizeAnswerOrder: old.randomizeAnswerOrder, answers: { create: answers },
        },
        select: { id: true },
      });
      await tx.quizQuestionPool.update({ where: { id }, data: { questionId: replacement.id } });
    }
    // Advance the quiz's timestamp for website consumers that track quiz revisions.
    await tx.quiz.update({ where: { id: quiz.id }, data: { updatedAt: new Date() } });
  });
}

export function decodeQuizCover(encoded: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    throw new BadRequestError("Provide plain base64 image data.");
  }
  const image = Buffer.from(encoded, "base64");
  if (!image.length || image.length > maxQuizCoverBytes || image.toString("base64") !== encoded) {
    throw new BadRequestError("Provide valid base64 for an image no larger than 2 MiB.");
  }
  return image;
}

export async function updateQuizCover(input: Revision, imageBase64?: string) {
  await assertEditorAvailable();
  await editableRevision(prisma, input);
  const image = imageBase64 === undefined ? await generateQuizCover(input.quizId) : decodeQuizCover(imageBase64);
  // The draft can change during generation. Check it before uploading and again when saving.
  await editableRevision(prisma, input);
  const cover = await storeQuizCover(input.quizId, image);
  try {
    const result = await saveDraft(input, tx => tx.quiz.update({
      where: { id: input.quizId }, data: { descriptionImageUrl: cover.url },
    }));
    return { ...result, coverUrl: cover.url };
  } catch (error) {
    const knownRollback = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
    if (knownRollback || (error instanceof AppError && error.statusCode < 500)) {
      await removeUnattachedQuizCover(cover.path);
    }
    throw error;
  }
}
