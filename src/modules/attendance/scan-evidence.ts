import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

/**
 * The few location evidence fields HR screens show for a scan.
 *
 * `location_evidence` also holds the selfie and poster photos (base64, up to
 * about 100 kB each), so screens read these fields instead of the whole column.
 * Values come back as stored JSON, so numbers stay numbers and strings stay strings.
 */
export interface ScanEvidenceSummary {
  readonly distanceMeters?: number;
  readonly accuracyMeters?: number;
  readonly geofenceRadiusMeters?: number;
  readonly selfieSha256?: string;
  readonly hasSelfie: boolean;
  readonly hasWallPoster: boolean;
}

interface EvidenceRow {
  readonly id: string;
  readonly distanceMeters: unknown;
  readonly accuracyMeters: unknown;
  readonly geofenceRadiusMeters: unknown;
  readonly selfieSha256: unknown;
  readonly hasSelfie: boolean;
  readonly hasWallPoster: boolean;
}

/** Stored JSON null or a missing key both read as "not there", as `??` did before. */
function present<T>(value: unknown): T | undefined {
  return value === null || value === undefined ? undefined : (value as T);
}

/** Summaries by scan id. Scans that do not exist are left out. */
export async function readScanEvidenceSummaries(
  scanIds: readonly string[],
): Promise<Map<string, ScanEvidenceSummary>> {
  if (scanIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<EvidenceRow[]>`
    SELECT id::text AS id,
           location_evidence->'distanceMeters' AS "distanceMeters",
           location_evidence->'accuracyMeters' AS "accuracyMeters",
           location_evidence->'geofenceRadiusMeters' AS "geofenceRadiusMeters",
           location_evidence->'selfieSha256' AS "selfieSha256",
           (jsonb_typeof(location_evidence->'selfieDataUrl') = 'string'
             AND location_evidence->>'selfieDataUrl' <> '') IS TRUE AS "hasSelfie",
           (jsonb_typeof(location_evidence->'wallPosterDataUrl') = 'string'
             AND location_evidence->>'wallPosterDataUrl' <> '') IS TRUE AS "hasWallPoster"
    FROM attendance_scan
    WHERE id IN (${Prisma.join(scanIds.map((id) => Prisma.sql`${id}::uuid`))})`;
  return new Map(
    rows.map((row) => [
      row.id,
      {
        distanceMeters: present<number>(row.distanceMeters),
        accuracyMeters: present<number>(row.accuracyMeters),
        geofenceRadiusMeters: present<number>(row.geofenceRadiusMeters),
        selfieSha256: present<string>(row.selfieSha256),
        hasSelfie: row.hasSelfie,
        hasWallPoster: row.hasWallPoster,
      },
    ]),
  );
}

/** Address of the HR-only photo route for one scan photo. */
export function scanPhotoUrl(scanId: string, kind: "selfie" | "wall"): string {
  return `/api/v1/hr/scans/${scanId}/photo?kind=${kind}`;
}
