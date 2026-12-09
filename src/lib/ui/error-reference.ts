/**
 * The short code shown on error screens. Next.js gives server errors a
 * `digest` that also appears in the server logs, so HR or IT can match a
 * screenshot to the log entry.
 */
export function errorReference(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("digest" in error)) return null;
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string" || !digest.trim()) return null;
  return `Reference ${digest.trim().slice(0, 8).toUpperCase()}`;
}
