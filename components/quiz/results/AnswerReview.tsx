import Image from "next/image";
import { CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { QuizResultsSection } from "./QuizResultsSection";

interface ReviewAnswer {
  id: string;
  isCorrect: boolean;
  wasSkipped: boolean;
  totalPoints: number | null;
  answer: { answerText: string; answerImageUrl: string | null } | null;
  textAnswer: string | null;
  question: {
    questionText: string;
    questionImageUrl: string | null;
    explanation: string | null;
    explanationImageUrl: string | null;
    explanationVideoUrl: string | null;
    answers: { answerText: string; answerImageUrl: string | null }[];
  };
}

function ReviewImage({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="relative mt-2 h-48 w-full max-w-md overflow-hidden rounded-lg">
      <Image src={src} alt={alt} fill className="object-contain" sizes="(max-width: 768px) 100vw, 448px" />
    </div>
  );
}

export function AnswerReview({ answers, revealAnswers }: { answers: ReviewAnswer[]; revealAnswers: boolean }) {
  return (
    <QuizResultsSection title="Answer review" className="space-y-4 p-4 sm:p-6">
      {!revealAnswers && (
        <p className="text-sm text-muted-foreground">Correct answers and explanations are not available yet.</p>
      )}
      {answers.length === 0 && <p className="text-muted-foreground">No submitted answers to review.</p>}
      <ol className="space-y-4">
        {answers.map((userAnswer, index) => {
          const { question, wasSkipped } = userAnswer;
          const isCorrect = userAnswer.isCorrect && !wasSkipped;

          return (
            <li key={userAnswer.id} className="space-y-4 rounded-md border border-border/60 bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-muted-foreground">Question {index + 1}</span>
                {isCorrect ? (
                  <Badge variant="outline" className="border-emerald-500 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 aria-hidden="true" className="mr-1 h-3 w-3" /> Correct
                  </Badge>
                ) : wasSkipped ? (
                  <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-300">Skipped</Badge>
                ) : (
                  <Badge variant="outline" className="border-rose-500 text-rose-700 dark:text-rose-300">
                    <XCircle aria-hidden="true" className="mr-1 h-3 w-3" /> Incorrect
                  </Badge>
                )}
              </div>
              <h4 className="text-lg font-semibold">{question.questionText}</h4>
              {question.questionImageUrl && <ReviewImage src={question.questionImageUrl} alt="Question image" />}
              <div>
                <p className="text-sm font-medium text-muted-foreground">Your answer</p>
                <p>{wasSkipped ? "No answer submitted" : userAnswer.answer?.answerText || userAnswer.textAnswer || "No answer"}</p>
                {!wasSkipped && userAnswer.answer?.answerImageUrl && (
                  <ReviewImage src={userAnswer.answer.answerImageUrl} alt="Your selected answer" />
                )}
              </div>
              {revealAnswers && !isCorrect && question.answers.length > 0 && (
                <div className="rounded-md bg-emerald-500/10 p-3">
                  <p className="mb-1 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                    {question.answers.length > 1 ? "Correct answers" : "Correct answer"}
                  </p>
                  {question.answers.map((answer, answerIndex) => (
                    <div key={answerIndex}>
                      <p>{answer.answerText}</p>
                      {answer.answerImageUrl && <ReviewImage src={answer.answerImageUrl} alt="Correct answer image" />}
                    </div>
                  ))}
                </div>
              )}
              {revealAnswers && (question.explanation || question.explanationImageUrl || question.explanationVideoUrl?.startsWith("https://")) && (
                <div className="space-y-2 rounded-md bg-muted p-3">
                  <p className="text-sm font-medium text-muted-foreground">Explanation</p>
                  {question.explanation && <p>{question.explanation}</p>}
                  {question.explanationImageUrl && <ReviewImage src={question.explanationImageUrl} alt="Explanation image" />}
                  {question.explanationVideoUrl?.startsWith("https://") && (
                    <a className="text-sm font-medium text-primary underline" href={question.explanationVideoUrl} target="_blank" rel="noreferrer">Watch explanation video</a>
                  )}
                </div>
              )}
              {userAnswer.totalPoints !== null && (
                <p className="text-sm text-muted-foreground">{userAnswer.totalPoints} points</p>
              )}
            </li>
          );
        })}
      </ol>
    </QuizResultsSection>
  );
}
