-- Indexes for queries that read whole tables: HR overview counts, the audit log,
-- scan windows, and the child-table lookups that deleting an intern runs.
-- Plain CREATE INDEX (not CONCURRENTLY): Prisma runs each migration in a transaction.
-- The tables are small on the pilot, so the short write lock is fine.

-- Sessions by date (reports, DTR, open days) and sessions waiting for HR.
CREATE INDEX IF NOT EXISTS "attendance_session_attendance_date_idx"
  ON "attendance_session" ("attendance_date");

-- Partial index: Prisma 6 cannot describe it in schema.prisma, so it lives only here.
-- Prisma 6 skips partial indexes when it compares, so `prisma migrate diff` from the
-- migrations to the schema stays empty (checked with Prisma 6.19).
CREATE INDEX IF NOT EXISTS "attendance_session_review_attendance_date_idx"
  ON "attendance_session" ("attendance_date")
  WHERE "status" = 'REVIEW';

-- Scans in a time window (overview count, flagged scans, shared phone check).
CREATE INDEX IF NOT EXISTS "attendance_scan_received_at_utc_idx"
  ON "attendance_scan" ("received_at_utc");

-- Scans of a session. The unique index from 0001 covers only accepted scans.
CREATE INDEX IF NOT EXISTS "attendance_scan_session_id_idx"
  ON "attendance_scan" ("session_id");

-- Audit log, newest first, with paging.
CREATE INDEX IF NOT EXISTS "audit_event_occurred_at_utc_id_idx"
  ON "audit_event" ("occurred_at_utc" DESC, "id" DESC);

-- Audit rows by a person (intern delete, actor filter).
CREATE INDEX IF NOT EXISTS "audit_event_actor_id_idx"
  ON "audit_event" ("actor_id");

-- Child rows looked up by their parent.
CREATE INDEX IF NOT EXISTS "attendance_revision_session_id_idx"
  ON "attendance_revision" ("session_id");

CREATE INDEX IF NOT EXISTS "hr_review_correction_request_id_idx"
  ON "hr_review" ("correction_request_id");

CREATE INDEX IF NOT EXISTS "correction_comment_correction_request_id_created_at_utc_idx"
  ON "correction_comment" ("correction_request_id", "created_at_utc");

CREATE INDEX IF NOT EXISTS "scan_intent_internship_id_idx"
  ON "scan_intent" ("internship_id");
