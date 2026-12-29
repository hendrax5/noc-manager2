-- Additive. Apply before deploying PAT authentication and management handlers.
CREATE TABLE IF NOT EXISTS "UserApiToken" (
  id SERIAL PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  "keyPrefix" TEXT NOT NULL,
  "keyHash" TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '[]',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserApiToken_keyHash_key"
  ON "UserApiToken"("keyHash");
CREATE INDEX IF NOT EXISTS "UserApiToken_userId_revokedAt_expiresAt_idx"
  ON "UserApiToken"("userId", "revokedAt", "expiresAt");

ALTER TABLE "IntegrationAuditLog"
  ADD COLUMN IF NOT EXISTS "userId" INTEGER REFERENCES "User"(id) ON DELETE SET NULL;
ALTER TABLE "IntegrationAuditLog"
  ADD COLUMN IF NOT EXISTS "userApiTokenId" INTEGER REFERENCES "UserApiToken"(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "IntegrationAuditLog_userApiTokenId_createdAt_idx"
  ON "IntegrationAuditLog"("userApiTokenId", "createdAt");
CREATE INDEX IF NOT EXISTS "IntegrationAuditLog_userId_createdAt_idx"
  ON "IntegrationAuditLog"("userId", "createdAt");
