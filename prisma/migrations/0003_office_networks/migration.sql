-- Office public addresses for the office Wi-Fi check. Empty means the check is off.
-- Safe for code that does not use it yet: the column has a default.
ALTER TABLE "office" ADD COLUMN IF NOT EXISTS "allowed_networks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
