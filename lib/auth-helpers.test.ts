import { auth } from "./auth";
import { prisma } from "./db";
import { ForbiddenError } from "./errors";
import { isAdmin, requireAdmin } from "./auth-helpers";

jest.mock("./auth", () => ({ auth: jest.fn() }));
jest.mock("./db", () => ({ prisma: { user: { findUnique: jest.fn() } } }));

const session = auth as unknown as jest.Mock;
const findRole = prisma.user.findUnique as unknown as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
});

test("an elevated session cannot authorize a database user without the admin role", async () => {
  session.mockResolvedValue({ user: { id: "player", role: "ADMIN" } });
  findRole.mockResolvedValue({ role: "USER" });
  await expect(requireAdmin()).rejects.toBeInstanceOf(ForbiddenError);
  await expect(isAdmin()).resolves.toBe(false);
});

test("admin authorization resolves the current database role", async () => {
  session.mockResolvedValue({ user: { id: "owner", role: "USER" } });
  findRole.mockResolvedValue({ role: "ADMIN" });
  await expect(requireAdmin()).resolves.toMatchObject({ id: "owner", role: "ADMIN" });
  expect(findRole).toHaveBeenCalledWith({ where: { id: "owner" }, select: { role: true } });
});

test("an admin session for a deleted account is denied", async () => {
  session.mockResolvedValue({ user: { id: "former-owner", role: "ADMIN" } });
  findRole.mockResolvedValue(null);
  await expect(requireAdmin()).rejects.toBeInstanceOf(ForbiddenError);
});
