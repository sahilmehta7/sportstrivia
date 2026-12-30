export function QuizzesPageHeader() {
  return (
    <header className="mb-6 max-w-3xl space-y-3 md:mb-10">
      <h1 className="font-[family-name:var(--font-barlow-condensed)] text-4xl font-bold leading-none tracking-tight sm:text-5xl lg:text-6xl">
        Sports trivia quizzes
      </h1>
      <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
        Find quizzes on cricket, football, tennis, basketball and more. Choose a sport, topic or daily challenge.
      </p>
    </header>
  );
}
