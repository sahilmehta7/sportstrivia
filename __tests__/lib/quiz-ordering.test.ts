import { buildQuizOrderBy } from "@/lib/dto/quiz-filters.dto";

describe("public quiz ordering", () => {
  it.each(["popularity", "rating", "createdAt"] as const)(
    "adds a unique tie breaker for %s so offset pages cannot reorder tied quizzes",
    sort => {
      const order = buildQuizOrderBy(sort);
      expect(Array.isArray(order)).toBe(true);
      expect(Array.isArray(order) ? order.at(-1) : order).toEqual({ id: "asc" });
    }
  );
});
