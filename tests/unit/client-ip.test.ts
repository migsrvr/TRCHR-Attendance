import { describe, expect, it } from "vitest";

import { clientIpFrom } from "@/lib/http/client-ip";

function request(headers: Record<string, string>) {
  return new Request("https://example.test/", { headers });
}

describe("clientIpFrom", () => {
  it("prefers x-real-ip, which Vercel sets", () => {
    expect(clientIpFrom(request({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }))).toBe("203.0.113.7");
  });

  it("falls back on the first x-forwarded-for entry", () => {
    expect(clientIpFrom(request({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("is undefined without either header", () => {
    expect(clientIpFrom(request({}))).toBeUndefined();
    expect(clientIpFrom(request({ "x-forwarded-for": " " }))).toBeUndefined();
  });
});
