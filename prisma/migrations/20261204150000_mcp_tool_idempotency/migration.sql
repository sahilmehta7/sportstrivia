CREATE TABLE "SportstriviaMcpIdempotencyKey" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "response" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SportstriviaMcpIdempotencyKey_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SportstriviaMcpIdempotencyKey_keyHash_key" ON "SportstriviaMcpIdempotencyKey"("keyHash");
CREATE INDEX "SportstriviaMcpIdempotencyKey_ownerId_operation_createdAt_idx" ON "SportstriviaMcpIdempotencyKey"("ownerId", "operation", "createdAt");
CREATE INDEX "SportstriviaMcpIdempotencyKey_expiresAt_idx" ON "SportstriviaMcpIdempotencyKey"("expiresAt");
ALTER TABLE "SportstriviaMcpIdempotencyKey" ENABLE ROW LEVEL SECURITY;
