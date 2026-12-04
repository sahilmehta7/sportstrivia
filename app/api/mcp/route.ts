import { z } from "zod";
import { prisma } from "@/lib/db";
import { authorizeMcp, oauthConfig, readScope, resourceMetadataUrl, writeScope } from "@/lib/autopilot/oauth";
import { batchInputSchema, editDraft, editDraftSchema, enqueueBatch, requestKeySchema } from "@/lib/autopilot/batches";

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
    topic: { type: "string" },
    sport: { type: "string" },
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
const quizRef = { quizId: string };
const revisionRef = { ...quizRef, contentHash: string };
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
        requestId: { type: "string", pattern: "^[A-Za-z0-9_-]{8,80}$" },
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
];

function rpc(id: string | number | null, result: unknown) {
  return Response.json({ jsonrpc: "2.0", id, result }, { headers: noCache });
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
  if (method === "tools/list") {
    return rpc(id, { tools: tools.filter(tool => principal.scopes.has(tool.scope)).map(tool => ({
      name: tool.name, description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations,
    })) });
  }
  if (method !== "tools/call") return rpcError(id, -32601, "Method not found");

  const call = z.object({ name: z.string(), arguments: z.unknown().optional() }).safeParse(params);
  if (!call.success) return rpcError(id, -32602, "Invalid tool call");
  const tool = tools.find(entry => entry.name === call.data.name);
  if (!tool) return rpcError(id, -32602, "Unknown tool");
  if (!principal.scopes.has(tool.scope)) {
    return new Response(null, {
      status: 403,
      headers: { ...noCache, "WWW-Authenticate": 'Bearer error="insufficient_scope", scope="' + tool.scope + '", resource_metadata="' + resourceMetadataUrl(config.resource) + '"' },
    });
  }
  try {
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
      .safeParse(call.data.arguments);
    if (!requestArgs.success) return rpc(id, text({ error: "Invalid quiz draft request." }, true));
    return rpc(id, text(await enqueueBatch(principal.subject, requestArgs.data.requestId, requestArgs.data.input)));
  } catch (error) {
    const message = error instanceof AppError && error.statusCode < 500 ? error.message
      : error instanceof z.ZodError ? error.issues.map(issue => issue.path.join(".") + ": " + issue.message).join("; ").slice(0, 400)
      : "The tool could not complete the request. Check the draft revision and Autopilot settings.";
    return rpc(id, text({ error: message }, true));
  }
}
