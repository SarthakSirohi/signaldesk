import { createHash } from "node:crypto";
import type { ErrorLog } from "../grouping.js";

interface ErrorTemplate {
  machine: string;
  /** May contain {number}, {ip} and {id}, which fillIn replaces. */
  text: string;
}

/**
 * Realistic errors for trying out the LLM on error logs and for measuring what grouping saves. They have no labels, so there is no right
 * answer to score them against, and they are not evaluation items (ADR 0008).
 */
export const ERROR_TEMPLATES: ErrorTemplate[] = [
  { machine: "checkout-api-1", text: "Card charge for order {number} declined by processor: insufficient_funds" },
  { machine: "gateway-1", text: "All 3 upstream servers for /api/checkout are unhealthy, returning 503 to every request" },
  { machine: "auth-api-2", text: "LDAP bind failed for service account svc-login: invalid credentials" },
  { machine: "reports-worker-1", text: "TypeError: Cannot read properties of undefined (reading 'total') at buildReport (report.js:{number})" },
  { machine: "backup-1", text: "Nightly backup skipped: previous backup job {id} is still running" },
  { machine: "invoices-worker-1", text: "Invoice {number} total does not match the sum of its lines (difference 0.01 EUR)" },
  { machine: "db-primary-1", text: "PostgreSQL primary {ip} stopped accepting connections: the database system is shutting down" },
  { machine: "web-3", text: "Unhandled exception in ProfileController.update: duplicate key value violates unique constraint users_email_key" },
  { machine: "auth-api-1", text: "SAML response rejected for tenant {number}: signing certificate expired" },
  { machine: "mailer-1", text: "SMTP server {ip} refused message {id}: 550 mailbox unavailable" },
  { machine: "payments-api-2", text: "Refund {id} could not be created: original transaction was already refunded" },
  { machine: "dns-1", text: "Zone transfer failed: internal names no longer resolve on any resolver" },
  { machine: "search-api-1", text: "Search returned 0 results for a query that matched {number} documents before the last index rebuild" },
  { machine: "auth-api-1", text: "Account {number} locked after 10 failed password attempts from {ip}" },
  { machine: "scheduler-1", text: "Cron job cleanup-temp-files exited with code 1: permission denied on /tmp/export" },
  { machine: "billing-worker-1", text: "Subscription {id} renewed twice in the same billing period" },
  { machine: "k8s-node-4", text: "Node not ready for {number} seconds: kubelet stopped posting status, 38 pods evicted" },
  { machine: "mobile-api-1", text: "JSON parse error in /v2/devices: unexpected end of input after {number} bytes" },
  { machine: "auth-api-2", text: "Redis session store returned a session that belongs to a different user (session {id})" },
  { machine: "files-api-1", text: "Upload {id} rejected: file type .exe is not allowed" },
  { machine: "payments-api-1", text: "Stripe webhook signature verification failed for event {id}" },
  { machine: "gateway-2", text: "TLS handshake failed for all clients: certificate for api.example.com has expired" },
  { machine: "orders-api-3", text: "Deadlock detected while updating stock for product {number}, transaction rolled back" },
  { machine: "auth-api-3", text: "Password reset token {id} could not be sent: no email address on account" },
  { machine: "analytics-1", text: "Export {id} is larger than the 2 GB limit and was cancelled" },
  { machine: "billing-worker-2", text: "Tax rate lookup failed for country code XK, invoice {number} left as draft" },
  { machine: "kafka-2", text: "Under-replicated partitions: {number}, no in-sync replica available for topic orders" },
  { machine: "web-1", text: "RangeError: Maximum call stack size exceeded in renderComments (comments.js:{number})" },
  { machine: "auth-api-1", text: "OAuth callback failed for provider google: redirect_uri_mismatch" },
  { machine: "notifications-1", text: "Push notification {id} dropped: device token is no longer registered" },
  { machine: "payments-api-2", text: "Currency conversion used a rate of 0 for transaction {id}" },
  { machine: "storage-1", text: "Object storage cluster lost quorum: 2 of 3 nodes unreachable, all writes are blocked" },
  { machine: "orders-api-1", text: "Order {number} moved from SHIPPED back to PENDING by a late status event" },
  { machine: "admin-api-1", text: "User {number} was denied access to /admin/settings: missing role owner" },
  { machine: "imports-worker-1", text: "Row {number} of the customer import was skipped: column phone is empty" },
  { machine: "billing-worker-1", text: "Dunning email not sent for overdue invoice {number}: template payment-reminder not found" },
  { machine: "cdn-origin-1", text: "Origin unreachable from all edge locations for {number} seconds" },
  { machine: "calendar-api-1", text: "Event {id} saved one hour early after the daylight saving time change" },
  { machine: "auth-api-2", text: "MFA code rejected for user {number}: server clock is 95 seconds ahead" },
  { machine: "metrics-1", text: "Metric http_requests_total dropped: label limit of {number} exceeded" },
  { machine: "payments-api-1", text: "Payment provider {ip} did not answer within 30 s, {number} payments are waiting" },
  { machine: "db-replica-2", text: "Replication lag is {number} seconds, replica removed from the read pool" },
  { machine: "images-worker-1", text: "Segmentation fault while resizing image {id}, worker process restarted" },
  { machine: "partners-api-1", text: "API key ending in 7f3c used by partner {number} was revoked yesterday" },
  { machine: "licences-1", text: "Licence server reports {number} seats in use, 0 seats left" },
];

/** Creates one error log from each template. The result is the same every time. */
export function createSyntheticErrors(): ErrorLog[] {
  return ERROR_TEMPLATES.map(({ machine, text }) => ({ machine, text: fillIn(text) }));
}

/** Replaces the placeholders with realistic details. The same template and seed give the same text. */
export function fillIn(template: string, seed = template): string {
  const bytes = createHash("sha256").update(seed).digest();
  return template
    .replaceAll("{number}", String(1000 + (bytes.readUInt16BE(0) % 9000)))
    .replaceAll("{ip}", `10.0.${bytes[2]}.${bytes[3]}`)
    .replaceAll("{id}", bytes.toString("hex", 4, 10));
}
