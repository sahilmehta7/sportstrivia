export function normalizeChoice(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function distinctChoices(answers: Array<{ text: string } | { answerText: string }>) {
  const choices = answers.map(answer => normalizeChoice("text" in answer ? answer.text : answer.answerText));
  return choices.every(Boolean) && new Set(choices).size === choices.length;
}

export function singleCorrectAnswer(answers: Array<{ isCorrect: boolean }>) {
  return answers.filter(answer => answer.isCorrect).length === 1;
}
