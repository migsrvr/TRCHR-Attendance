import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { checkSchema } from "@/lib/db/schema-check";
import { qrKeysProblem } from "@/lib/qr/signer";

export const dynamic = "force-dynamic";

/**
 * Readiness check, and the check to run after every deploy: database reachable,
 * schema as new as the code (no migration missing), auth secret set, and QR
 * signing keys that actually work. Answers ok or not and a short reason, never
 * a secret.
 */
export async function GET(): Promise<NextResponse> {
  const problems: Record<string, string> = {};
  const checks = {
    database: false,
    schema: false,
    authSecret: Boolean(process.env.BETTER_AUTH_SECRET && process.env.BETTER_AUTH_SECRET.length >= 16),
    qrKeys: false,
  };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = true;
  } catch {
    problems.database = "Could not reach the database.";
  }

  if (checks.database) {
    const schema = await checkSchema(prisma);
    checks.schema = schema.ok;
    if (!schema.ok) problems.schema = schema.reason;
  } else {
    problems.schema = "Not checked: no database.";
  }

  if (!checks.authSecret) problems.authSecret = "BETTER_AUTH_SECRET is missing or shorter than 16 characters.";

  const qrProblem = qrKeysProblem();
  checks.qrKeys = qrProblem === null;
  if (qrProblem) problems.qrKeys = qrProblem;

  const ready = Object.values(checks).every(Boolean);
  return NextResponse.json(
    {
      status: ready ? "ready" : "degraded",
      checks,
      problems,
      time: new Date().toISOString(),
    },
    {
      status: ready ? 200 : 503,
      headers: {
        "Cache-Control": "private, no-store",
      },
    },
  );
}
