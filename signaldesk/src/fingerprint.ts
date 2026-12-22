import { createHash } from "node:crypto";

// One placeholder for every kind of detail, because a random ID can be all digits.
const PLACEHOLDER = "<*>";

// The order matters: whole timestamps, IDs and IPs go before the plain numbers inside them.
const CHANGING_DETAILS = [
  // ISO timestamp: 2026-12-23T10:15:00.123Z or 2026-12-23 10:15:00+05:30
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}([.,]\d+)?)?(Z|[+-]\d{2}:?\d{2})?/gi,
  // UUID
  /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi,
  // IPv6 address with "::": ::1 or fe80::a1
  /(?<![\w:])([0-9a-f]{1,4}(:[0-9a-f]{1,4})*)?::([0-9a-f]{1,4}(:[0-9a-f]{1,4})*)(?!\w)/gi,
  // Full IPv6 address
  /(?<![\w:])([0-9a-f]{1,4}:){7}[0-9a-f]{1,4}(?!\w)/gi,
  // ID of 8 or more characters with a digit before a letter, so "postgres15" is not one
  /(?<![a-z0-9])(?=[a-z0-9]{8})(?=[a-z]*\d+[a-z])[a-z0-9]+/gi,
  // Hexadecimal ID with a digit anywhere
  /(?<![a-z0-9])(?=[a-f]*\d)[0-9a-f]{8,}(?![a-z0-9])/gi,
  // IPv4 address or number, including decimals
  /\d+(\.\d+)*/g,
];

/** Error logs with the same fingerprint are repeats of one problem on one machine. */
export function fingerprintErrorLog(machine: string, text: string): string {
  const stableText = CHANGING_DETAILS.reduce(
    (current, detail) => current.replace(detail, PLACEHOLDER),
    text,
  );
  return createHash("sha256").update(JSON.stringify([machine, stableText])).digest("hex");
}
