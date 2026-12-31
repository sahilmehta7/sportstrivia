import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { prisma } from "@/lib/db";
import { isAutopilotPaused, matchesQuizRevision, readQuizRevision } from "@/lib/autopilot/batches";
import { instagramDestination, signedReel } from "@/lib/autopilot/publishing";
import { approveAutopilotBatch, regenerateAutopilotPreview, revokeAutopilotApproval, setAutopilotPaused } from "./actions";

export const dynamic = "force-dynamic";

export default async function AutopilotPage() {
  await requireAdmin();
  const [paused, batches] = await Promise.all([
    isAutopilotPaused(),
    prisma.autopilotBatch.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const target = instagramDestination();
  const entries = await Promise.all(batches.map(async batch => {
    const review = batch.status === "REVIEW" && batch.quizId
      ? await readQuizRevision(prisma, batch.quizId) : null;
    const current = Boolean(review && batch.contentHash && matchesQuizRevision(review, batch.contentHash));
    const preview = current && batch.previewKey ? await signedReel(batch.previewKey, 600).catch(() => null) : null;
    const quiz = review ?? (batch.quizId ? await prisma.quiz.findUnique({
      where: { id: batch.quizId }, select: { id: true, title: true, slug: true },
    }) : null);
    return { batch, quiz, review, current, preview };
  }));

  return <main className="space-y-6 p-6">
    <h1 className="text-2xl font-bold">Sportstrivia Autopilot</h1>
    <p>{paused ? "Paused" : "Running"} · Instagram {target ? "@" + target.handle : "unconfigured"}</p>
    <form action={setAutopilotPaused}>
      <button className="rounded border px-4 py-2" name="paused" value={paused ? "false" : "true"}>
        {paused ? "Resume" : "Pause"}
      </button>
    </form>
    <p>Pausing stops new work. Already scheduled posts can be managed in Metricool.</p>
    {!entries.length && <p>No quiz batches yet.</p>}
    {entries.map(({ batch, quiz, review, current, preview }) => {
      const evidence = current && batch.factCheck && typeof batch.factCheck === "object" && !Array.isArray(batch.factCheck)
        && Array.isArray(batch.factCheck.checks) ? batch.factCheck.checks : [];
      return <section key={batch.id} className="space-y-3 rounded border p-4">
        <h2 className="font-semibold">{quiz?.title ?? "Quiz batch"} · {batch.status}</h2>
        {batch.issue && <p>{batch.issue}</p>}
        {batch.sitePublishedAt && quiz && <Link className="underline" href={"/quizzes/" + quiz.slug}>Open live quiz</Link>}
        {batch.metricoolPostId && <p>Metricool post {batch.metricoolPostId}</p>}
        {batch.socialUrl && <a className="underline" href={batch.socialUrl}>Open Instagram Reel</a>}
        {batch.status === "APPROVED" && <form action={revokeAutopilotApproval}>
          <input type="hidden" name="batchId" value={batch.id} />
          <button className="rounded border px-3 py-2">Revoke approval</button>
        </form>}
        {batch.status === "ATTENTION" && !batch.sitePublishedAt && !batch.metricoolPostId && <form action={regenerateAutopilotPreview}>
          <input type="hidden" name="batchId" value={batch.id} />
          <button className="rounded border px-3 py-2">Retry preparation</button>
        </form>}
        {review && <>
          <Link className="underline" href={"/admin/quizzes/" + review.id + "/edit"}>Edit quiz</Link>
          {!current && <p role="status">This draft has changed or has no current review. Regenerate the preview to check it again.</p>}
          {current && !evidence.length && <p role="status">No automated review is available. Verify every answer manually.</p>}
          <details>
            <summary>Review questions and sources</summary>
            <ol className="list-decimal space-y-2 pl-5">
              {review.questionPool.map(({ question }) => {
                const check = evidence.find(entry => entry && typeof entry === "object" && !Array.isArray(entry) && entry.questionId === question.id);
                const info = check && typeof check === "object" && !Array.isArray(check) ? check : null;
                return <li key={question.id}>
                  <p>{question.questionText}</p>
                  <ul className="list-disc pl-5">
                    {[...question.answers].sort((a, b) => a.displayOrder - b.displayOrder).map(answer => <li key={answer.id}>
                      {answer.answerText}{answer.isCorrect ? " (correct)" : ""}
                    </li>)}
                  </ul>
                  {question.explanation && <p>{question.explanation}</p>}
                  <p>{typeof info?.verdict === "string" ? info.verdict : "Manual verification needed"}. {typeof info?.note === "string" && info.note}</p>
                  {Array.isArray(info?.sources) && info.sources.map((url, index) => typeof url === "string" &&
                    url.startsWith("https://") && <p key={index}><a className="underline" href={url} target="_blank" rel="noreferrer">Source {index + 1}</a></p>)}
                </li>;
              })}
            </ol>
          </details>
          {preview ? <video className="max-h-96" controls preload="metadata" src={preview} /> : <p>Preview unavailable.</p>}
          <form action={regenerateAutopilotPreview}>
            <input type="hidden" name="batchId" value={batch.id} />
            <button className="rounded border px-3 py-2">Regenerate preview after edits</button>
          </form>
          {!paused && target && preview && batch.contentHash && batch.previewKey && <form action={approveAutopilotBatch} className="flex max-w-lg flex-col gap-2">
            <input type="hidden" name="batchId" value={batch.id} />
            <input type="hidden" name="contentHash" value={batch.contentHash} />
            <input type="hidden" name="previewKey" value={batch.previewKey} />
            <input type="hidden" name="destination" value={target.key} />
            <label>Instagram caption<textarea className="block w-full rounded border p-2" name="caption" required maxLength={1800} /></label>
            <p>Caption ends with “Play the full quiz via the link in bio.”</p>
            <label>Reel publication time (IST)<input className="block rounded border p-2" type="datetime-local" name="reelAt" required /></label>
            <label><input type="checkbox" name="reviewed" value="yes" required /> I verified the answers, Reel, caption and Instagram account.</label>
            <button className="rounded border px-3 py-2">Approve website publication and schedule Reel</button>
          </form>}
        </>}
      </section>;
    })}
  </main>;
}
