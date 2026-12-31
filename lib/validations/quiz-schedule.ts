import { BadRequestError } from "@/lib/errors";

const fields = ["startTime", "endTime", "answersRevealTime"] as const;
type Field = typeof fields[number];
type Schedule = Partial<Record<Field, Date | null>>;

// The admin editor displays UTC. Preserve offsets supplied by other API clients.
export function parseQuizSchedule(input: Partial<Record<Field, unknown>>, existing: Schedule = {}) {
  const patch: Schedule = {};
  for (const key of fields) {
    const value = input[key];
    if (value === undefined || value === "") continue;
    if (value === null) {
      patch[key] = null;
      continue;
    }
    if (typeof value !== "string") throw new BadRequestError(`Invalid ${key}.`);
    const date = new Date(/(Z|[+-]\d\d:\d\d)$/.test(value) ? value : value + "Z");
    const day = value.slice(0, 10);
    const midnight = new Date(day + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || !Number.isFinite(midnight.getTime()) ||
        midnight.toISOString().slice(0, 10) !== day || Number(value.slice(11, 13)) > 23) {
      throw new BadRequestError(`Invalid ${key}.`);
    }
    patch[key] = date;
  }
  const { startTime, endTime } = { ...existing, ...patch };
  if (startTime && endTime && endTime <= startTime) {
    throw new BadRequestError("The quiz must end after it starts.");
  }
  return patch;
}
