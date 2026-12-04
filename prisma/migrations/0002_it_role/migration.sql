-- Adds the IT role: reads every HR page and manages HR and intern accounts.
-- Adding an enum value is safe for code that does not use it yet.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'IT';
