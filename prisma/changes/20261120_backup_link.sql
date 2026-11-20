BEGIN;
ALTER TABLE "CircuitHop" ADD COLUMN IF NOT EXISTS "pathRole" TEXT NOT NULL DEFAULT 'primary';
INSERT INTO "ServiceWorkType" ("name", "normalizedName", "operation", "defaultJobCategoryId", "sortOrder", "active", "createdAt", "updatedAt")
VALUES (
  'Penambahan Backup Link & Perangkat',
  'penambahan backup link & perangkat',
  'BackupLink',
  (SELECT "id" FROM "JobCategory" WHERE "active" = true AND lower("name") IN ('perubahan layanan', 'installasi') ORDER BY CASE WHEN lower("name") = 'perubahan layanan' THEN 0 ELSE 1 END, "id" LIMIT 1),
  50,
  true,
  NOW(),
  NOW()
)
ON CONFLICT ("normalizedName") DO NOTHING;
COMMIT;
