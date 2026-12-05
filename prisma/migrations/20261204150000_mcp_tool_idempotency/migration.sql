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

CREATE TABLE "SportstriviaMcpGenerationJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL UNIQUE,
    "requestHash" TEXT NOT NULL,
    "brief" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "result" JSONB,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "SportstriviaMcpGenerationJob_status_leaseUntil_createdAt_idx"
ON "SportstriviaMcpGenerationJob"("status", "leaseUntil", "createdAt");
ALTER TABLE "SportstriviaMcpGenerationJob" ENABLE ROW LEVEL SECURITY;
