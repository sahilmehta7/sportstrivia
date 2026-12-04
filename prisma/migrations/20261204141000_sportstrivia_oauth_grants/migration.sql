CREATE TABLE "SportstriviaOAuthGrant" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "clientId" TEXT NOT NULL,
  "redirectUri" TEXT NOT NULL,
  "resource" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "challenge" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "codeExpiresAt" TIMESTAMP(3) NOT NULL,
  "codeUsedAt" TIMESTAMP(3),
  "accessHash" TEXT,
  "accessExpiresAt" TIMESTAMP(3),
  "refreshHash" TEXT,
  "refreshExpiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SportstriviaOAuthGrant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SportstriviaOAuthGrant_codeHash_key" ON "SportstriviaOAuthGrant"("codeHash");
CREATE UNIQUE INDEX "SportstriviaOAuthGrant_accessHash_key" ON "SportstriviaOAuthGrant"("accessHash");
CREATE UNIQUE INDEX "SportstriviaOAuthGrant_refreshHash_key" ON "SportstriviaOAuthGrant"("refreshHash");
CREATE INDEX "SportstriviaOAuthGrant_ownerId_idx" ON "SportstriviaOAuthGrant"("ownerId");
CREATE INDEX "SportstriviaOAuthGrant_codeExpiresAt_idx" ON "SportstriviaOAuthGrant"("codeExpiresAt");
CREATE INDEX "SportstriviaOAuthGrant_refreshExpiresAt_idx" ON "SportstriviaOAuthGrant"("refreshExpiresAt");

-- Tokens are server-only. Supabase client roles have no RLS policy for this table.
ALTER TABLE "SportstriviaOAuthGrant" ENABLE ROW LEVEL SECURITY;
