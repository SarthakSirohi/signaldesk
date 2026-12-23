import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import { actionMessage, reviewNoticeMessage } from "../src/messages.js";

const incident = {
  _id: new ObjectId("6949f0000000000000000001"),
  text: "Card charged twice\n\nPlease refund me.",
  classification: {
    category: "billing",
    priority: "P1",
    llmConfidence: 0.9,
    reason: "A duplicate payment.",
  },
  finalConfidence: 0.85,
} as const;

describe("reviewNoticeMessage", () => {
  it("gives the reviewer the ID, the text and the suggestion", () => {
    const message = reviewNoticeMessage({ ...incident, finalConfidence: 0.55 });

    expect(message.to).toBe("slack");
    expect(message.text).toContain("needs review");
    expect(message.text).toContain("6949f0000000000000000001");
    expect(message.text).toContain("Card charged twice\n\nPlease refund me.");
    expect(message.text).toContain("billing");
    expect(message.text).toContain("P1");
    expect(message.text).toContain("0.55");
  });
});

describe("actionMessage", () => {
  it("writes a Slack message", () => {
    const message = actionMessage("slack", incident);

    expect(message).toMatchObject({ to: "slack" });
    expect(JSON.stringify(message)).toMatch(/P1 billing.*6949f0000000000000000001.*charged twice/);
  });

  it("writes a GitHub Issue whose title is the first line", () => {
    const message = actionMessage("github_issue", incident);

    expect(message).toMatchObject({ to: "github", title: "[P1 billing] Card charged twice" });
    expect(JSON.stringify(message)).toMatch(/6949f0000000000000000001.*Please refund me/);
  });

  describe("for a reviewed incident", () => {
    const reviewedAt = new Date("2026-12-23T10:00:00Z");

    it("uses the corrected labels, without the final confidence or the LLM's reason", () => {
      const review = { category: "bug", priority: "P0", reviewedAt } as const;
      const issue = actionMessage("github_issue", { ...incident, review });
      const slack = actionMessage("slack", { ...incident, review });

      expect(issue).toMatchObject({ title: "[P0 bug] Card charged twice" });
      for (const message of [issue, slack]) {
        expect(JSON.stringify(message)).toContain("reviewed by a person");
        expect(JSON.stringify(message)).not.toMatch(/P1|billing|0\.85|duplicate payment/);
      }
    });

    it("keeps the LLM's reason when its classification was approved", () => {
      const review = { category: "billing", priority: "P1", reviewedAt } as const;

      expect(actionMessage("github_issue", { ...incident, review })).toMatchObject({
        body: expect.stringContaining("A duplicate payment."),
      });
    });

    it("needs no classification", () => {
      const { _id, text } = incident;
      const review = { category: "bug", priority: "P0", reviewedAt } as const;

      expect(actionMessage("github_issue", { _id, text, review })).toMatchObject({
        title: "[P0 bug] Card charged twice",
        body: expect.not.stringContaining("undefined"),
      });
    });
  });

  it("does not let an incident's text notify everyone or pose as a link in Slack", () => {
    const text = "<!channel> see <https://evil.example|our site> & more";

    expect(actionMessage("slack", { ...incident, text })).toMatchObject({
      text: expect.stringContaining(
        "&lt;!channel&gt; see &lt;https://evil.example|our site&gt; &amp; more",
      ),
    });
  });

  it("does not let an incident's text leave its code block in a GitHub Issue", () => {
    const text = "Logs:\n````\n@everyone closes #1";

    expect(actionMessage("github_issue", { ...incident, text })).toMatchObject({
      body: expect.stringContaining(`\`\`\`\`\`text\n${text}\n\`\`\`\`\``),
    });
  });

  it("shortens a long text and title, because both services have limits", () => {
    const long = { ...incident, text: "x".repeat(100_000) };
    const issue = actionMessage("github_issue", long);
    const slack = actionMessage("slack", long);

    expect(issue.to === "github" && issue.title.length).toBeLessThanOrEqual(256);
    expect(issue.to === "github" && issue.body.length).toBeLessThan(10_000);
    expect(slack.to === "slack" && slack.text.length).toBeLessThan(10_000);
  });

  it("does not cut an emoji in half, because half of one is not valid text", () => {
    const issue = actionMessage("github_issue", { ...incident, text: `${"x".repeat(99)}😀 more` });

    // An emoji's first half without its second half.
    expect(issue.to === "github" && issue.title).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("shows an incident's text as a quote in Slack, apart from SignalDesk's own lines", () => {
    expect(actionMessage("slack", incident)).toMatchObject({
      text: expect.stringContaining("\n>>> Card charged twice\n\nPlease refund me."),
    });
  });

  it("gives a title to a text that starts with blank lines", () => {
    expect(actionMessage("github_issue", { ...incident, text: "\n \n  Disk full  \nmore" })).toMatchObject({
      title: "[P1 billing] Disk full",
    });
  });
});
