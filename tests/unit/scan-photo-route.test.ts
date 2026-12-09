import { describe, expect, it, vi } from "vitest";

const guard = vi.hoisted(() => ({
  requireApiCan: vi.fn().mockResolvedValue({ userId: "hr-1", role: "HR", status: "ACTIVE" }),
}));
vi.mock("@/lib/auth/session", () => guard);

vi.mock("@/lib/db", () => ({
  prisma: {
    $queryRaw: vi.fn(),
  },
}));

import { GET } from "@/app/api/v1/hr/scans/[id]/photo/route";
import { prisma } from "@/lib/db";

const VALID_ID = "11111111-1111-4111-8111-111111111111";

describe("GET /api/v1/hr/scans/[id]/photo", () => {
  it("answers 404 to non-UUID scan ids", async () => {
    const res = await GET(new Request("http://localhost:3000/api/v1/hr/scans/not-a-uuid/photo"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("streams decoded JPEG bytes with a short private cache", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ photo: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" }] as never);

    const res = await GET(
      new Request(`http://localhost:3000/api/v1/hr/scans/${VALID_ID}/photo?kind=selfie`),
      { params: Promise.resolve({ id: VALID_ID }) },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    // Short, so a photo removed by retention stops showing soon after.
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(0);
  });

  it("returns 404 when the requested photo frame is absent", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ photo: null }] as never);

    const res = await GET(
      new Request(`http://localhost:3000/api/v1/hr/scans/${VALID_ID}/photo?kind=wall`),
      { params: Promise.resolve({ id: VALID_ID }) },
    );
    expect(res.status).toBe(404);
  });

  it("returns 404 when the scan does not exist", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([] as never);

    const res = await GET(
      new Request(`http://localhost:3000/api/v1/hr/scans/${VALID_ID}/photo?kind=selfie`),
      { params: Promise.resolve({ id: VALID_ID }) },
    );
    expect(res.status).toBe(404);
  });

  it("asks for the photo permission, which IT does not have", async () => {
    await GET(new Request(`http://localhost:3000/api/v1/hr/scans/${VALID_ID}/photo?kind=selfie`), {
      params: Promise.resolve({ id: VALID_ID }),
    });
    expect(guard.requireApiCan).toHaveBeenLastCalledWith(expect.any(Request), "view_photos");
  });
});
