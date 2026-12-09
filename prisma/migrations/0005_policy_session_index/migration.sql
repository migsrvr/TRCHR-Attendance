-- Sessions per policy version: the Office and QR and Policies pages count them
-- for every version, which read the whole attendance_session table without this.
-- Plain CREATE INDEX (not CONCURRENTLY): Prisma runs each migration in a transaction.
-- The table is small on the pilot, so the short write lock is fine.
CREATE INDEX IF NOT EXISTS "attendance_session_policy_version_id_idx"
  ON "attendance_session" ("policy_version_id");
