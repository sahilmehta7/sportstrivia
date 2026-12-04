import { auth } from "./auth";
import { prisma } from "./db";
import { UserRole } from "@prisma/client";
import { UnauthorizedError, ForbiddenError } from "./errors";

export async function getCurrentUser() {
  const session = await auth();
  return session?.user;
}

export async function requireAuth() {
  const user = await getCurrentUser();
  if (!user?.id) {
    throw new UnauthorizedError();
  }
  return user;
}

async function getCurrentRole(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  return user?.role;
}

export async function requireAdmin() {
  const user = await requireAuth();
  if ((await getCurrentRole(user.id)) !== UserRole.ADMIN) {
    throw new ForbiddenError("Admin access required");
  }
  return { ...user, role: UserRole.ADMIN };
}

export async function isAdmin() {
  const user = await getCurrentUser();
  return user?.id ? (await getCurrentRole(user.id)) === UserRole.ADMIN : false;
}
