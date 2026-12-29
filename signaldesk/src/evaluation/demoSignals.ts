// What the recorded demo shows. Written by us, so nothing here comes from the dataset. The minute
// is when it arrives, counted from the start of the recorded hour.

interface DemoError {
  minute: number;
  machine: string;
  // May contain {number}, {ip} and {id}, which change with every repeat.
  text: string;
  count: number;
}

interface DemoTicket {
  minute: number;
  subject: string;
  body: string;
}

export const DEMO_ERRORS: DemoError[] = [
  { minute: 3, machine: "orders-api-1", count: 40, text: "Database query timed out after {number} ms (connection {id})" },
  { minute: 4, machine: "orders-api-2", count: 15, text: "Database query timed out after {number} ms (connection {id})" },
  { minute: 12, machine: "payments-api-1", count: 8, text: "Payment for order {number} failed: gateway {ip} returned 502" },
  { minute: 19, machine: "auth-api-1", count: 6, text: "SAML response rejected for tenant {number}: signing certificate expired" },
  { minute: 26, machine: "search-api-1", count: 1, text: "Search returned 0 results for a query that matched {number} documents before the last index rebuild" },
  { minute: 33, machine: "storage-1", count: 22, text: "Object storage cluster lost quorum: 2 of 3 nodes unreachable, write {id} is blocked" },
  { minute: 41, machine: "reports-worker-1", count: 3, text: "TypeError: Cannot read properties of undefined (reading 'total') at buildReport (report.js:{number})" },
  { minute: 48, machine: "billing-worker-1", count: 2, text: "Subscription {id} renewed twice in the same billing period" },
];

export const DEMO_TICKETS: DemoTicket[] = [
  { minute: 1, subject: "Charged twice for October", body: "Hello, my card statement shows two payments for the same invoice. Please refund one of them." },
  { minute: 6, subject: "Nobody in our office can open the app", body: "Since about nine this morning every page ends in an error for all forty of us. We can't take any orders." },
  { minute: 8, subject: "Locked out after changing phones", body: "I got a new phone and the login codes still go to my old one, so I can't sign in to my account any more." },
  { minute: 11, subject: "Dark mode, please", body: "We work at night. It would be great if the dashboard had a dark theme." },
  { minute: 15, subject: "Export stops halfway", body: "When I export more than about 500 rows, the CSV file ends in the middle of a line. Smaller exports are fine." },
  { minute: 17, subject: "Question about the login page and our invoice", body: "The new login page looks different, and the invoice link on it is gone. Is that on purpose? Where do I find our invoices now?" },
  { minute: 22, subject: "VAT number missing on invoice", body: "Our accountant needs our VAT number on the invoices. Could you add it and send us the last three again?" },
  { minute: 24, subject: "Do you offer training for new teams?", body: "We are hiring twelve people in spring and would like to know which training you offer and in which languages." },
  { minute: 29, subject: "Password reset mail never arrives", body: "I have asked for a new password four times today. No mail arrives, and it is not in spam either." },
  { minute: 31, subject: "Something is off with my account", body: "The numbers I see today are not the ones I saw yesterday. Can somebody have a look?" },
  { minute: 35, subject: "Calendar sync with Outlook", body: "Please let us sync the project calendar with Outlook. At the moment we copy every date by hand." },
  { minute: 38, subject: "App crashes when I attach a photo", body: "On my tablet the app closes as soon as I choose a photo. It happens every time since the last update." },
  { minute: 44, subject: "Cancel or pause?", body: "We may not need the service over the summer. Is it better to cancel, or can we pause and keep our data?" },
  { minute: 46, subject: "Website down again", body: "Your status page says everything works, but our site has shown error 503 for twenty minutes now." },
  { minute: 52, subject: "Former employee still has access", body: "Someone who left last month can still open our shared folders. Please remove that access at once." },
  { minute: 55, subject: "Thanks!", body: "Just wanted to say that your support team solved my problem very quickly yesterday." },
];
