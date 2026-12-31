import { drainEffects } from "@/lib/services/completion-recovery.service";
jest.mock("@/lib/db", () => ({ prisma: {} }));
jest.mock("@/lib/services/badge.service", () => ({}));
jest.mock("@/lib/services/collection.service", () => ({}));
jest.mock("@/lib/services/gamification.service", () => ({}));
jest.mock("@/lib/services/notification.service", () => ({}));

test("checkpoints successes, retries only failed effects and never touches points", async () => {
  const run = jest.fn(async (key: string) => { if (key === "collections") throw Error("offline"); });
  const save = jest.fn(async () => true);
  expect(await drainEffects(["badges", "collections", "levels"], run, save)).toEqual(["collections"]);
  expect(save.mock.calls).toEqual([[["collections","levels"]],[["collections"]]]);
  expect(run.mock.calls.flat()).toEqual(["badges","collections","levels"]);
});
test("stops immediately when another worker owns the lease", async () => {
  const run = jest.fn(async () => undefined);
  await drainEffects(["badges","levels"], run, async () => false);
  expect(run).toHaveBeenCalledTimes(1);
});
