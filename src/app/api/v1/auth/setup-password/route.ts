import type { UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { isStaff } from "@/lib/auth/permissions";
import { clientIpFrom } from "@/lib/http/client-ip";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId, parseJsonBody } from "@/lib/http/guard";
import { logWarn } from "@/lib/http/logger";
import { assertRateLimit, authRateLimiter } from "@/lib/http/rate-limit";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/ui/password";
import { redeemSetupToken } from "@/modules/accounts";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    token: z.string().min(8).max(512),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
    privacyNoticeVersion: z.string().max(40).optional(),
  })
  .strict();

export async function POST(request: Request): Promise<NextResponse> {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const ip = clientIpFrom(request) ?? "local";
    assertRateLimit(authRateLimiter, `setup-password:${ip}`);

    const body = await parseJsonBody(request, bodySchema);
    const redeemed = await redeemSetupToken({
      token: body.token,
      newPassword: body.newPassword,
      privacyNoticeVersion: body.privacyNoticeVersion,
      correlationId,
    });

    // The password is saved and the link used up from here on, so this always
    // answers 200. Sign the person in straight away so first-run redirects work;
    // if that fails, send them to sign in with the new password instead.
    const { setCookies, outcome } = await signIn(request, redeemed, body.newPassword);
    const signedIn = outcome === "signed_in";
    if (!signedIn) {
      logWarn("auth.setup_password.sign_in_failed", { outcome, userId: redeemed.userId, correlationId });
    }

    const response = jsonResponse(
      {
        ok: true,
        role: redeemed.role,
        signedIn,
        redirectTo: !signedIn ? SIGN_IN_AFTER_SAVE : isStaff(redeemed.role) ? "/hr" : "/welcome/camera",
      },
      200,
      { "X-Correlation-Id": correlationId },
    );
    for (const cookie of setCookies) {
      response.headers.append("set-cookie", cookie);
    }

    return response;
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}

/** The sign-in screen, told to confirm the password was saved. */
const SIGN_IN_AFTER_SAVE = "/sign-in?notice=password-saved";

/** Signs in with the new password; never throws. */
async function signIn(
  request: Request,
  redeemed: { readonly email: string; readonly role: UserRole },
  password: string,
): Promise<{ readonly setCookies: string[]; readonly outcome: string }> {
  try {
    const signInResponse = await auth.api.signInEmail({
      body: {
        email: redeemed.email,
        password,
        rememberMe: redeemed.role === "INTERN",
      },
      headers: request.headers,
      asResponse: true,
    });
    if (!signInResponse.ok) return { setCookies: [], outcome: `status_${signInResponse.status}` };
    const setCookies =
      typeof signInResponse.headers.getSetCookie === "function"
        ? signInResponse.headers.getSetCookie()
        : [signInResponse.headers.get("set-cookie")].filter((c): c is string => Boolean(c));
    return setCookies.some(isSessionCookie)
      ? { setCookies, outcome: "signed_in" }
      : { setCookies: [], outcome: "no_session_cookie" };
  } catch {
    // The error can quote the email, so only the fact of the failure is logged.
    return { setCookies: [], outcome: "threw" };
  }
}

/** Better Auth's session cookie ("better-auth.session_token", "__Secure-" in production) with a value. */
function isSessionCookie(cookie: string): boolean {
  const [pair = ""] = cookie.split(";");
  const separator = pair.indexOf("=");
  if (separator < 0) return false;
  return pair.slice(0, separator).trim().endsWith("session_token") && pair.slice(separator + 1).trim().length > 0;
}
