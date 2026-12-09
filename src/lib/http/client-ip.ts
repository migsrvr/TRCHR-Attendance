/**
 * The caller's public IP address. The one place that reads it: the scan route
 * (office network check) and the setup page ("Add this network") both use it.
 *
 * On Vercel both headers are set by the platform, so the phone cannot choose
 * them. Behind another proxy they could be forged; see docs/known-issues.md.
 */
export function clientIpFrom(request: { headers: { get(name: string): string | null } }): string | undefined {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
}
