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
    ["numbers joined to a unit", "Read 64bytes", "Read 512bytes"],
    ["numbers with thousands separators", "Query took 1,500 ms", "Query took 900 ms"],
    ["IDs with one digit", "Payment pay_kq7wzbtn declined", "Payment pay_m4xrtqpz declined"],
    ["IDs that start with a digit", "Request req-7hqkzwbt failed", "Request req-kq7wzbtn failed"],
    ["IDs under 8 characters", "Order A1B2C3 failed", "Order D4E5F6 failed"],
    ["ports after an IPv6 address", "refused ::1:3001", "refused ::1:50213"],
    [
      "HTTP dates",
      "Expired Wed, 23 Dec 2026 10:15:00 GMT",
      "Expired Thu, 01 Jan 2026 09:05:00 GMT",
    ],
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
    ["db-postgres15 is down", "db-rabbitmq3 is down"],
    ["oauth2callback failed", "base64decode failed"],
    ["Cannot reach std::cache", "Cannot reach std::queue"],
  ])("differs between different errors: %s / %s", (first, second) => {
    expect(fingerprintErrorLog("web-1", first)).not.toBe(fingerprintErrorLog("web-1", second));
  });
});
