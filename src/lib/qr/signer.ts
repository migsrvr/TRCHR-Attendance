/**
 * Office QR credential signer (Technical Design v1.0 section 5).
 *
 * Issues an application-specific HS256 JWS carrying iss, aud, kid, nbf, exp,
 * checkpointId, action, and credentialVersion. Never embeds intern PII.
 */

import { SignJWT } from "jose";

export interface QrCredentialClaims {
  /** Issuer of the credential (office-scoped issuer id). */
  readonly iss: string;
  /** Intended audience (application id). */
  readonly aud: string;
  /** Key id within the QR signing keyring. */
  readonly kid: string;
  /** Checkpoint UUID this credential is bound to. */
  readonly checkpointId: string;
  /** TIME_IN or TIME_OUT. */
  readonly action: "TIME_IN" | "TIME_OUT";
  /** Credential version at issue time; an increment revokes old copies. */
  readonly credentialVersion: number;
}

export interface SignQrCredentialInput extends QrCredentialClaims {
  readonly expiresAtUtc: Date;
  readonly notBeforeUtc?: Date;
}

export interface QrKeyringConfig {
  readonly issuer: string;
  readonly audience: string;
  readonly activeKid: string;
  readonly keyring: Readonly<Record<string, string>>;
}

const MIN_SECRET_LENGTH = 16;

/**
 * Custom application prefix prepended to signed QR tokens so native iOS/Android
 * camera apps and Google Lens treat the poster as an opaque TRCHR credential
 * rather than a clickable web URL.
 */
export const QR_TOKEN_PREFIX = "trchr1.";

export async function signQrCredential(
  input: SignQrCredentialInput,
  signingSecret: string,
): Promise<string> {
  if (!signingSecret || signingSecret.length < MIN_SECRET_LENGTH) {
    throw new Error("QR signing secret must be at least 16 characters");
  }
  if (!input.kid.trim()) {
    throw new Error("QR signing kid is required");
  }
  if (!Number.isInteger(input.credentialVersion) || input.credentialVersion <= 0) {
    throw new Error("credentialVersion must be a positive integer");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const nbfSec = input.notBeforeUtc ? Math.floor(input.notBeforeUtc.getTime() / 1000) : nowSec;
  const expSec = Math.floor(input.expiresAtUtc.getTime() / 1000);

  const jws = await new SignJWT({
    checkpointId: input.checkpointId,
    action: input.action,
    credentialVersion: input.credentialVersion,
  })
    .setProtectedHeader({ alg: "HS256", kid: input.kid, typ: "JWT" })
    .setIssuer(input.iss)
    .setAudience(input.aud)
    .setIssuedAt(nowSec)
    .setNotBefore(nbfSec)
    .setExpirationTime(expSec)
    .sign(new TextEncoder().encode(signingSecret));

  return `${QR_TOKEN_PREFIX}${jws}`;
}

type QrEnv = Readonly<Record<string, string | undefined>>;

/** Reads the keyring, or says what is wrong with it (never showing a key). */
function readQrKeyring(env: QrEnv): { config: QrKeyringConfig } | { problem: string } {
  const issuer = env.QR_ISSUER?.trim() || "trchr:office";
  const audience = env.QR_AUDIENCE?.trim() || "trchr:attendance";
  const activeKid = env.QR_ACTIVE_KID?.trim() || "k1";

  const rawJson = env.QR_SIGNING_KEYS_JSON?.trim();
  let keyring: Record<string, string> = {};

  if (rawJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { problem: "QR_SIGNING_KEYS_JSON is not valid JSON." };
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { problem: "QR_SIGNING_KEYS_JSON must map key ids to secrets." };
    }
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.length >= MIN_SECRET_LENGTH) {
        keyring[k] = v;
      }
    }
  } else if (env.QR_SIGNING_KEY_SECRET) {
    if (env.QR_SIGNING_KEY_SECRET.length >= MIN_SECRET_LENGTH) keyring = { [activeKid]: env.QR_SIGNING_KEY_SECRET };
  } else {
    return { problem: "QR signing keys are not set." };
  }

  if (!keyring[activeKid]) {
    return { problem: `No QR signing key of at least ${MIN_SECRET_LENGTH} characters for the active key id "${activeKid}".` };
  }

  return { config: { issuer, audience, activeKid, keyring } };
}

/** What is wrong with the QR signing keys, or null when they work. Safe to show: it never includes a key. */
export function qrKeysProblem(env: QrEnv = process.env): string | null {
  const result = readQrKeyring(env);
  return "problem" in result ? result.problem : null;
}

/** Load the server QR keyring and active kid from environment variables. */
export function loadQrKeyringConfig(env: QrEnv = process.env): QrKeyringConfig {
  const result = readQrKeyring(env);
  if ("problem" in result) throw new Error(result.problem);
  return result.config;
}
