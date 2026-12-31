import { z } from "zod";
import { randomUUID } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/quiz-cache";
import { prisma } from "@/lib/db";
import { authorizeMcp, oauthConfig, readScope, resourceMetadataUrl, writeScope } from "@/lib/autopilot/oauth";
import { analyticsScope, operationsScope, publishScope, quizWriteScope } from "@/lib/autopilot/oauth-scopes";
import { batchInputSchema, editDraft, editDraftSchema, enqueueBatch, requestKeySchema } from "@/lib/autopilot/batches";
import * as mcpTools from "@/lib/autopilot/mcp-tools";

import { AppError } from "@/lib/errors";
import {
  editQuestionsSchema, editQuizQuestions, generateCoverSchema, getQuiz, maxCoverBase64Length,
  readQuizSchema, searchQuizzes, searchQuizzesSchema, updateQuizCover, updateQuizSeo, updateSeoSchema,
  uploadCoverSchema,
} from "@/lib/autopilot/quiz-editor";

export const runtime = "nodejs";
export const maxDuration = 60;
const protocols = ["2025-11-25", "2025-06-18", "2025-03-26"];
const noCache = { "Cache-Control": "no-store" };
const text = (value: unknown, isError = false) => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
});
const rpcSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string().max(100), z.number().int()]).optional(),
  method: z.string().max(100),
  params: z.unknown().optional(),
});

const quizBrief = {
  type: "object",
  properties: {
    kind: { const: "generate" },
    topic: { type: "string", minLength: 3, maxLength: 160 },
    sport: { type: "string", minLength: 2, maxLength: 50 },
    difficulty: { enum: ["EASY", "MEDIUM", "HARD"] },
    numQuestions: { type: "integer", minimum: 3, maximum: 15 },
  },
  required: ["kind", "topic", "sport", "difficulty", "numQuestions"],
  additionalProperties: false,
};

function objectSchema(properties: Record<string, unknown>, required: string[] = []) {
  return { type: "object", properties, required, additionalProperties: false };
}
const string = { type: "string" };
const entityId = { type: "string", pattern: "^[a-z0-9]{10,40}$" };
const requestId = { type: "string", pattern: "^[A-Za-z0-9_-]{8,80}$" };
const quizRef = { quizId: entityId };
const revisionRef = { ...quizRef, contentHash: { type: "string", pattern: "^[a-f0-9]{64}$" } };
const revisionFields = ["quizId", "contentHash"];

const editorialTools = [
  {
    name: "search_quizzes",
    description: "Search website quizzes by title or slug, with optional sport and status filters.",
    scope: readScope,
    inputSchema: objectSchema({
      query: string, sport: string, status: { enum: ["DRAFT", "REVIEW", "PUBLISHED", "ARCHIVED"] },
      limit: { type: "integer", minimum: 1, maximum: 30 }, offset: { type: "integer", minimum: 0, maximum: 10000 },
    }),
    annotations: { readOnlyHint: true },
    execute: (input: unknown) => searchQuizzes(searchQuizzesSchema.parse(input ?? {})),
  },
  {
    name: "read_quiz",
    description: "Read a quiz, its SEO and cover, and up to 20 questions with their answers. Retrieves the content hash required for edits.",
    scope: readScope,
    inputSchema: objectSchema({ ...quizRef, questionOffset: { type: "integer", minimum: 0, maximum: 10000 } }, ["quizId"]),
    annotations: { readOnlyHint: true },
    execute: (input: unknown) => getQuiz(readQuizSchema.parse(input)),
  },
  {
    name: "edit_quiz_draft_questions",
    description: "Edit existing questions in a fixed standard draft. Use pool IDs and the latest hash from read_quiz. Omitted fields stay as they are.",
    scope: writeScope,
    inputSchema: objectSchema({
      ...revisionRef,
      questions: { type: "array", minItems: 1, maxItems: 15, items: objectSchema({
        poolId: string, text: string, hint: { type: ["string", "null"] }, explanation: { type: ["string", "null"] },
        answers: { type: "array", minItems: 2, maxItems: 4, items: objectSchema({
          text: string, isCorrect: { type: "boolean" },
        }, ["text", "isCorrect"]) },
      }, ["poolId"]) },
    }, [...revisionFields, "questions"]),
    annotations: { idempotentHint: false, openWorldHint: false },
    execute: (input: unknown) => editQuizQuestions(editQuestionsSchema.parse(input)),
  },
  {
    name: "update_quiz_draft_seo",
    description: "Change the SEO title, meta description, or keywords of an unpublished draft. Use the latest content hash.",
    scope: writeScope,
    inputSchema: objectSchema({
      ...revisionRef, seoTitle: { type: ["string", "null"], maxLength: 100 },
      seoDescription: { type: ["string", "null"], maxLength: 160 },
      seoKeywords: { type: "array", maxItems: 20, items: string },
    }, revisionFields),
    annotations: { idempotentHint: false, openWorldHint: false },
    execute: (input: unknown) => updateQuizSeo(updateSeoSchema.parse(input)),
  },
  {
    name: "generate_quiz_draft_cover",
    description: "Generate and attach a 16:9 cover for an unpublished draft with the website's AI cover generator.",
    scope: writeScope,
    inputSchema: objectSchema(revisionRef, revisionFields),
    annotations: { idempotentHint: false, openWorldHint: true },
    execute: (input: unknown) => updateQuizCover(generateCoverSchema.parse(input)),
  },
  {
    name: "upload_quiz_draft_cover",
    description: "Attach a supplied still JPEG, PNG or WebP of up to 2 MiB as a 16:9 cover. Send plain base64 without a data URL prefix.",
    scope: writeScope,
    inputSchema: objectSchema({ ...revisionRef, imageBase64: { type: "string", maxLength: maxCoverBase64Length } }, [...revisionFields, "imageBase64"]),
    annotations: { idempotentHint: false, openWorldHint: true },
    execute: (input: unknown) => {
      const { imageBase64, ...draft } = uploadCoverSchema.parse(input);
      return updateQuizCover(draft, imageBase64);
    },
  },
];

const tools = [
  {
    name: "edit_quiz_draft_metadata",
    description: "Update a quiz draft's title and description using the current review hash. Regenerates its Reel preview.",
    inputSchema: {
      type: "object",
      properties: {
        batchId: { type: "string" },
        contentHash: { type: "string" },
        title: { type: "string", minLength: 3, maxLength: 100 },
        description: { type: "string", minLength: 3, maxLength: 500 },
      },
      required: ["batchId", "contentHash", "title", "description"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
    scope: writeScope,
  },
  {
    name: "list_content_batches",
    description: "List the latest Sportstrivia quiz and Reel batches and their publishing status.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    scope: readScope,
  },
  {
    name: "queue_quiz_draft",
    description: "Queue one standard quiz and Reel preview for human review. Retries must reuse requestId.",
    inputSchema: {
      type: "object",
      properties: {
        requestId,
        input: { oneOf: [quizBrief, {
          type: "object", properties: { kind: { const: "import" }, quiz: { type: "object" } },
          required: ["kind", "quiz"], additionalProperties: false,
        }] },
      },
      required: ["requestId", "input"],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    scope: writeScope,
  },
  ...editorialTools,
  { name: "create_quiz", description: "Create an unpublished standard quiz directly from supplied questions without starting Autopilot or Reel generation.", scope: quizWriteScope, inputSchema: objectSchema({ requestId: { type: "string", pattern: "^[A-Za-z0-9_-]{8,80}$" }, quiz: { type: "object" } }, ["requestId", "quiz"]), annotations: { idempotentHint: true, openWorldHint: false } },
  { name: "generate_quiz", description: "Queue website-only quiz generation and return a job ID immediately. Use get_job_status to retrieve the unpublished draft when ready.", scope: quizWriteScope, inputSchema: objectSchema({ requestId, topic: quizBrief.properties.topic, sport: quizBrief.properties.sport, difficulty: quizBrief.properties.difficulty, numQuestions: quizBrief.properties.numQuestions, instructions: { type: "string", maxLength: 1000 } }, ["requestId", "topic", "sport", "difficulty", "numQuestions"]), annotations: { idempotentHint: true, openWorldHint: true } },
  { name: "update_quiz", description: "Update quiz metadata and SEO using the latest content hash. Published quizzes accept SEO-only edits with both quiz-write and publish scopes; gameplay content and Autopilot batches remain protected.", scope: quizWriteScope, inputSchema: objectSchema({ ...revisionRef, title: string, description: { type: ["string", "null"] }, sport: string, difficulty: { enum: ["EASY", "MEDIUM", "HARD"] }, seoTitle: string, seoDescription: string, seoKeywords: { type: "array", items: string } }, revisionFields), annotations: { idempotentHint: false, openWorldHint: false } },
  {
    name: "add_quiz_questions",
    description: "Add multiple-choice questions to an unpublished fixed standard quiz using its latest content hash.",
    scope: quizWriteScope,
    inputSchema: objectSchema({
      ...revisionRef,
      questions: { type: "array", minItems: 1, maxItems: 15, items: objectSchema({
        text: { type: "string", minLength: 1, maxLength: 400 },
        difficulty: quizBrief.properties.difficulty,
        hint: { type: ["string", "null"], minLength: 1, maxLength: 400 },
        explanation: { type: ["string", "null"], minLength: 1, maxLength: 1200 },
        answers: { type: "array", minItems: 2, maxItems: 4, items: objectSchema({
          text: { type: "string", minLength: 1, maxLength: 250 }, isCorrect: { type: "boolean" },
        }, ["text", "isCorrect"]) },
      }, ["text", "answers"]) },
    }, [...revisionFields, "questions"]),
    annotations: { idempotentHint: false, openWorldHint: false },
  },
  { name: "remove_quiz_questions", description: "Remove selected question pool entries from an unpublished quiz, retaining at least three questions.", scope: quizWriteScope, inputSchema: objectSchema({ ...revisionRef, poolIds: { type: "array", minItems: 1, maxItems: 15, items: string } }, [...revisionFields, "poolIds"]), annotations: { idempotentHint: false, openWorldHint: false } },
  { name: "validate_quiz", description: "Validate quiz structure. With factCheck enabled, valid also requires a completed review supporting every answer with retrieved sources. Manual review or insufficient evidence returns false.", scope: readScope, inputSchema: objectSchema({ ...quizRef, factCheck: { type: "boolean", default: false } }, ["quizId"]), annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: "publish_quiz", description: "Publish a structurally valid quiz after explicit PUBLISH confirmation and a current revision hash. Review factual accuracy separately before publishing.", scope: publishScope, inputSchema: objectSchema({ ...revisionRef, confirmation: { const: "PUBLISH" } }, [...revisionFields, "confirmation"]), annotations: { destructiveHint: false, openWorldHint: true } },
  { name: "unpublish_quiz", description: "Take a quiz offline after an explicit UNPUBLISH confirmation and current revision hash.", scope: publishScope, inputSchema: objectSchema({ ...revisionRef, confirmation: { const: "UNPUBLISH" } }, [...revisionFields, "confirmation"]), annotations: { destructiveHint: false, openWorldHint: true } },
  { name: "schedule_quiz", description: "Review factual accuracy separately before setting future availability with explicit SCHEDULE confirmation. Quiz metadata may appear in Coming Soon before that time.", scope: publishScope, inputSchema: objectSchema({ ...revisionRef, publishAt: { type: "string", format: "date-time" }, confirmation: { const: "SCHEDULE" } }, [...revisionFields, "publishAt", "confirmation"]), annotations: { destructiveHint: false, openWorldHint: true } },
  { name: "get_quiz_performance", description: "Return quiz attempts, completion, score, response-time, and answer totals for an optional date range.", scope: analyticsScope, inputSchema: objectSchema({ quizId: string, from: { type: "string", format: "date-time" }, to: { type: "string", format: "date-time" } }, ["quizId"]), annotations: { readOnlyHint: true } },
  { name: "get_top_quizzes", description: "Rank quizzes by completed attempts for an optional date range.", scope: analyticsScope, inputSchema: objectSchema({ from: { type: "string", format: "date-time" }, to: { type: "string", format: "date-time" }, limit: { type: "integer", minimum: 1, maximum: 50 } }), annotations: { readOnlyHint: true } },
  { name: "get_search_analytics", description: "Return internal search volume and zero-result query counts, optionally filtered by context.", scope: analyticsScope, inputSchema: objectSchema({ context: { enum: ["QUIZ", "TOPIC"] } }), annotations: { readOnlyHint: true } },
  { name: "get_system_health", description: "Check database availability and non-secret generator and Autopilot configuration state.", scope: operationsScope, inputSchema: objectSchema({}), annotations: { readOnlyHint: true } },
  { name: "get_autopilot_status", description: "Report Autopilot enablement, pause state, queue counts, generator configuration, and worker verification limits.", scope: operationsScope, inputSchema: objectSchema({}), annotations: { readOnlyHint: true } },
  { name: "get_job_status", description: "Read the status of your quiz generation job or Autopilot batch by ID.", scope: quizWriteScope, inputSchema: objectSchema({ jobId: string }, ["jobId"]), annotations: { readOnlyHint: true } },
];

function validationMessage(error: z.ZodError) {
  return error.issues.map(issue => {
    const field = issue.path.join(".") || "arguments";
    if (issue.code === "too_small") return field + ": minimum " + issue.minimum;
    if (issue.code === "too_big") return field + ": maximum " + issue.maximum;
    return field + ": " + issue.code;
  }).join("; ").slice(0, 400);
}

function rpc(id: string | number | null, result: unknown) {
  return Response.json({ jsonrpc: "2.0", id, result }, { headers: noCache });
}

async function releaseResult(operation: Promise<{ slug: string }>) {
  const result = await operation;
  try {
    revalidateTag(CACHE_TAGS.quiz(result.slug), { expire: 0 });
    revalidatePath("/quizzes/" + result.slug);
    revalidatePath("/sitemap.xml");
  } catch {
    console.error(JSON.stringify({ event: "mcp_quiz_cache_revalidation_failed" }));
  }
  return text(result);
}

function rpcError(id: string | number | null, code: number, message: string) {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { headers: noCache, status: id === null ? 400 : 200 });
}

const standardBodyLimit = 64 * 1024;

async function readLimitedBody(request: Request, canUpload: boolean) {
  const limit = canUpload ? maxCoverBase64Length + standardBodyLimit : standardBodyLimit;
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return { value: JSON.parse(body + decoder.decode()) as unknown, bytes };
    bytes += value.length;
    if (bytes > limit) {
      await reader.cancel();
      throw new Error("Request exceeds the tool size limit");
    }
    body += decoder.decode(value, { stream: true });
  }
}

function connectionError(request: Request, config: ReturnType<typeof oauthConfig>) {
  if (!config || new URL(request.url).origin !== new URL(config.resource).origin) {
    return new Response(null, { status: 404, headers: noCache });
  }
  const origin = request.headers.get("origin");
  if (origin && ![new URL(config.resource).origin, "https://chatgpt.com"].includes(origin)) {
    return new Response(null, { status: 403, headers: noCache });
  }
  return null;
}

export function GET(request: Request) {
  return connectionError(request, oauthConfig()) ??
    new Response(null, { status: 405, headers: { ...noCache, Allow: "POST" } });
}

export async function POST(request: Request) {
  const config = oauthConfig();
  const rejected = connectionError(request, config);
  if (rejected || !config) return rejected ?? new Response(null, { status: 404, headers: noCache });
  let principal;
  try {
    principal = await authorizeMcp(request, config);
  } catch {
    return new Response(null, { status: 503, headers: noCache });
  }
  if (!principal) {
    const error = request.headers.has("authorization") ? 'error="invalid_token", ' : "";
    return new Response(null, {
      status: 401,
      headers: {
        ...noCache,
        "WWW-Authenticate": 'Bearer ' + error + 'resource_metadata="' + resourceMetadataUrl(config.resource) + '"',
      },
    });
  }
  const version = request.headers.get("mcp-protocol-version");
  if (version && !protocols.includes(version)) return new Response(null, { status: 400 });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return new Response(null, { status: 415 });
  }
  let payload;
  try {
    payload = await readLimitedBody(request, principal.scopes.has(writeScope));
  } catch {
    return rpcError(null, -32700, "Invalid JSON or request size");
  }
  const parsed = rpcSchema.safeParse(payload.value);
  if (!parsed.success) return rpcError(null, -32600, "Invalid request");
  const { id, method, params } = parsed.data;
  if (payload.bytes > standardBodyLimit && (method !== "tools/call" ||
      !z.object({ name: z.literal("upload_quiz_draft_cover") }).safeParse(params).success)) {
    return rpcError(id ?? null, -32600, "Only cover uploads may exceed 64 KiB.");
  }
  if (id === undefined) return new Response(null, { status: 202, headers: noCache });

  if (method === "initialize") {
    const requested = z.object({ protocolVersion: z.string() }).safeParse(params);
    if (!requested.success) return rpcError(id, -32602, "Invalid parameters");
    return rpc(id, {
      protocolVersion: protocols.includes(requested.data.protocolVersion) ? requested.data.protocolVersion : protocols[0],
      capabilities: { tools: {} },
      serverInfo: { name: "sportstrivia", version: "1.0.0" },
    });
  }
  if (method === "ping") return rpc(id, {});
  const canUseTool = (tool: (typeof tools)[number]) => principal.scopes.has(tool.scope) ||
    (tool.name === "get_job_status" && principal.scopes.has(operationsScope));
  if (method === "tools/list") {
    return rpc(id, { tools: tools.filter(canUseTool).map(tool => ({
      name: tool.name, description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations,
    })) });
  }
  if (method !== "tools/call") return rpcError(id, -32601, "Method not found");

  const call = z.object({ name: z.string(), arguments: z.unknown().optional() }).safeParse(params);
  if (!call.success) return rpcError(id, -32602, "Invalid tool call");
  const tool = tools.find(entry => entry.name === call.data.name);
  if (!tool) return rpcError(id, -32602, "Unknown tool");
  if (!canUseTool(tool)) {
    return new Response(null, {
      status: 403,
      headers: { ...noCache, "WWW-Authenticate": 'Bearer error="insufficient_scope", scope="' + tool.scope + '", resource_metadata="' + resourceMetadataUrl(config.resource) + '"' },
    });
  }
  try {
    const args = call.data.arguments;
    switch (tool.name) {
      case "create_quiz": return rpc(id, text(await mcpTools.createQuiz(principal.subject, mcpTools.createQuizSchema.parse(args))));
      case "generate_quiz": return rpc(id, text(await mcpTools.generateQuiz(principal.subject, mcpTools.generateQuizSchema.parse(args))));
      case "update_quiz": return rpc(id, await releaseResult(mcpTools.updateQuiz(mcpTools.updateQuizSchema.parse(args), principal.scopes.has(publishScope))));
      case "add_quiz_questions": return rpc(id, text(await mcpTools.addQuizQuestions(mcpTools.addQuestionsSchema.parse(args))));
      case "remove_quiz_questions": return rpc(id, text(await mcpTools.removeQuizQuestions(mcpTools.removeQuestionsSchema.parse(args))));
      case "validate_quiz": return rpc(id, text(await mcpTools.validateQuiz(mcpTools.validateQuizSchema.parse(args))));
      case "publish_quiz": return rpc(id, await releaseResult(mcpTools.publishQuiz(mcpTools.publishQuizSchema.parse(args))));
      case "unpublish_quiz": return rpc(id, await releaseResult(mcpTools.unpublishQuiz(mcpTools.unpublishQuizSchema.parse(args))));
      case "schedule_quiz": return rpc(id, await releaseResult(mcpTools.scheduleQuiz(mcpTools.scheduleQuizSchema.parse(args))));
      case "get_quiz_performance": return rpc(id, text(await mcpTools.getQuizPerformance(mcpTools.performanceSchema.parse(args))));
      case "get_top_quizzes": return rpc(id, text(await mcpTools.getTopQuizzes(mcpTools.topSchema.parse(args ?? {}))));
      case "get_search_analytics": return rpc(id, text(await mcpTools.getSearchAnalytics(mcpTools.searchAnalyticsSchema.parse(args ?? {}))));
      case "get_system_health": return rpc(id, text(await mcpTools.getSystemHealth()));
      case "get_autopilot_status": return rpc(id, text(await mcpTools.getAutopilotStatus()));
      case "get_job_status": return rpc(id, text(await mcpTools.getJobStatus(principal.subject, mcpTools.jobStatusSchema.parse(args), principal.scopes.has(operationsScope))));
    }
    if ("execute" in tool && typeof tool.execute === "function") {
      return rpc(id, text(await tool.execute(call.data.arguments)));
    }
    if (tool.name === "list_content_batches") {
      const rows = await prisma.autopilotBatch.findMany({
        orderBy: { createdAt: "desc" }, take: 20,
        select: { id: true, status: true, quizId: true, contentHash: true, reelAt: true, metricoolPostId: true, socialUrl: true, createdAt: true },
      });
      return rpc(id, text(rows));
    }
    if (tool.name === "edit_quiz_draft_metadata") {
      const args = editDraftSchema.safeParse(call.data.arguments);
      return args.success
        ? rpc(id, text(await editDraft(args.data)))
        : rpc(id, text({ error: "Invalid metadata edit." }, true));
    }
    const requestArgs = z.object({ requestId: requestKeySchema, input: batchInputSchema }).strict()
      .parse(call.data.arguments);
    return rpc(id, text(await enqueueBatch(principal.subject, requestArgs.requestId, requestArgs.input)));
  } catch (error) {
    const reference = randomUUID();
    const expected = error instanceof AppError && (error.statusCode < 500 || error instanceof mcpTools.McpServiceError);
    const code = error instanceof z.ZodError ? "VALIDATION_ERROR" : expected ? error.code : "INTERNAL_ERROR";
    console.error(JSON.stringify({ event: "mcp_tool_error", tool: tool.name, reference, code }));
    const message = expected ? error.message
      : error instanceof z.ZodError ? validationMessage(error)
      : "The tool could not complete the request. Use the reference when reporting this error.";
    return rpc(id, text({ error: message, code, reference,
      ...(error instanceof mcpTools.McpServiceError && error.jobId ? { jobId: error.jobId } : {}),
    }, true));
  }
}
