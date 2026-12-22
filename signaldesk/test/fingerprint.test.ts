import { describe, expect, it } from "vitest";
import { fingerprintErrorLog } from "../src/fingerprint.js";

describe("fingerprintErrorLog", () => {
  it.each([
    ["numbers", "Query took 1500 ms", "Query took 27.5 ms"],
    [
      "UUIDs",
      "Order 3f2b8c1e-9d4a-4e6f-8b7a-1c2d3e4f5a6b not found",
      "Order a81bc81b-dead-4e5d-abff-90865d1e13b1 not found",
    ],
    ["short IDs", "Payment pay_8f3k29x1 declined", "Payment pay_77ab3c4d declined"],
    ["an ID that happens to be all digits", "Commit 7fa81b2c failed", "Commit 12345678 failed"],
    ["IPv4 addresses", "connect ECONNREFUSED 172.18.0.5:3002", "connect ECONNREFUSED 10.0.0.12:3002"],
    ["IPv6 addresses", "connect ECONNREFUSED ::1:3001", "connect ECONNREFUSED fe80::a1:3001"],
    [
      "timestamps",
      "Token expired at 2026-12-23T10:15:00.123Z",
      "Token expired at 2026-01-02 03:04:05+05:30",
    ],
  ])("ignores changing %s", (_detail, first, second) => {
    expect(fingerprintErrorLog("web-1", first)).toBe(fingerprintErrorLog("web-1", second));
  });

  it("differs between machines, even when only their number differs", () => {
    expect(fingerprintErrorLog("web-1", "Disk full")).not.toBe(
      fingerprintErrorLog("web-2", "Disk full"),
    );
  });

  it.each([
    ["Disk full", "Out of memory"],
    ["postgres15 is down", "rabbitmq3 is down"],
    ["Cannot reach std::cache", "Cannot reach std::queue"],
  ])("differs between different errors: %s / %s", (first, second) => {
    expect(fingerprintErrorLog("web-1", first)).not.toBe(fingerprintErrorLog("web-1", second));
  });
});
