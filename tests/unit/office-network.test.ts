import { describe, expect, it } from "vitest";

import { isOnOfficeNetwork, parseOfficeNetwork } from "@/lib/geo/office-network";

describe("parseOfficeNetwork", () => {
  it("accepts single addresses and ranges, IPv4 and IPv6", () => {
    expect(parseOfficeNetwork("203.0.113.7")).toBe("203.0.113.7");
    expect(parseOfficeNetwork(" 203.0.113.0/24 ")).toBe("203.0.113.0/24");
    expect(parseOfficeNetwork("2001:db8:abcd:12::/64")).toBe("2001:db8:abcd:12::/64");
    expect(parseOfficeNetwork("2001:db8::1")).toBe("2001:db8::1");
  });

  it("refuses anything that is not an address or a sensible range", () => {
    expect(parseOfficeNetwork("")).toBeNull();
    expect(parseOfficeNetwork("office wifi")).toBeNull();
    expect(parseOfficeNetwork("203.0.113.300")).toBeNull();
    expect(parseOfficeNetwork("203.0.113.0/33")).toBeNull();
    // Too wide: would let a whole provider in.
    expect(parseOfficeNetwork("203.0.0.0/8")).toBeNull();
    expect(parseOfficeNetwork("2001:db8::/32")).toBeNull();
  });
});

describe("isOnOfficeNetwork", () => {
  const networks = ["203.0.113.7", "198.51.100.0/24", "2001:db8:abcd:12::/64"];

  it("matches an exact address, an IPv4 range and an IPv6 /64", () => {
    expect(isOnOfficeNetwork("203.0.113.7", networks)).toBe(true);
    expect(isOnOfficeNetwork("198.51.100.200", networks)).toBe(true);
    expect(isOnOfficeNetwork("2001:db8:abcd:12:aaaa:bbbb:cccc:dddd", networks)).toBe(true);
    expect(isOnOfficeNetwork("::ffff:203.0.113.7", networks)).toBe(true);
  });

  it("does not match other addresses", () => {
    expect(isOnOfficeNetwork("203.0.113.8", networks)).toBe(false);
    expect(isOnOfficeNetwork("2001:db8:abcd:13::1", networks)).toBe(false);
  });

  it("is unknown (null) when no network is set or the address is missing or garbage", () => {
    expect(isOnOfficeNetwork("203.0.113.7", [])).toBeNull();
    expect(isOnOfficeNetwork(undefined, networks)).toBeNull();
    expect(isOnOfficeNetwork("not-an-ip", networks)).toBeNull();
  });
});
