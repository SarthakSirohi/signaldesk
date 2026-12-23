import { afterEach, describe, expect, it, vi } from "vitest";
import { createSender } from "../src/senders.js";

const settings = {
  slackWebhookUrl: "https://hooks.slack.test/services/secret-path",
  githubToken: "secret_token",
  githubRepo: "owner/repo",
};
const slackMessage = { to: "slack", text: "Disk full" } as const;
const issue = { to: "github", title: "Disk full", body: "Details" } as const;

const answerWith = (answer: () => Promise<Response>) => {
  const fetch = vi.fn<typeof globalThis.fetch>(answer);
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const requestSentTo = (fetch: ReturnType<typeof answerWith>) => {
  const [url, init] = fetch.mock.calls[0] ?? [];
  return { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)), init };
};
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("in mock mode", () => {
  it("contacts nobody", async () => {
    const fetch = answerWith(async () => new Response("ok"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const sender = createSender();

    await sender.send(slackMessage);
    await sender.send(issue);

    expect(sender.isMock).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("outside mock mode", () => {
  it("posts a Slack message to the webhook", async () => {
    const fetch = answerWith(async () => new Response("ok"));

    const sender = createSender(settings);
    await sender.send(slackMessage);

    expect(sender.isMock).toBe(false);
    expect(requestSentTo(fetch)).toMatchObject({
      url: settings.slackWebhookUrl,
      body: { text: "Disk full" },
      init: { method: "POST" },
    });
  });

  it("creates a GitHub Issue in the repository", async () => {
    const fetch = answerWith(async () => new Response("{}", { status: 201 }));

    await createSender(settings).send(issue);

    const { url, headers, body, init } = requestSentTo(fetch);
    expect(init?.method).toBe("POST");
    expect(url).toBe("https://api.github.com/repos/owner/repo/issues");
    expect(headers.get("Authorization")).toBe("Bearer secret_token");
    expect(body).toEqual({ title: "Disk full", body: "Details" });
  });

  it("follows no redirect, because fetch would turn the POST into a GET that creates nothing", async () => {
    const fetch = answerWith(async () => new Response("{}", { status: 201 }));

    await createSender(settings).send(issue);

    expect(requestSentTo(fetch).init?.redirect).toBe("error");
  });

  it("rejects when the service refuses, and says why", async () => {
    answerWith(async () => new Response("no_service", { status: 404 }));
    await expect(createSender(settings).send(slackMessage)).rejects.toThrow(
      "Slack answered 404: no_service",
    );

    answerWith(async () => new Response("Bad credentials", { status: 401 }));
    await expect(createSender(settings).send(issue)).rejects.toThrow(
      "GitHub answered 401: Bad credentials",
    );
  });

  it("does not repeat a secret in the error, because the API shows it", async () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    answerWith(async () => {
      throw new TypeError("fetch failed", { cause: refused });
    });

    const error = await createSender(settings).send(slackMessage).catch(String);

    expect(error).toContain("Cannot reach Slack (ECONNREFUSED)");
    expect(error).not.toContain("secret");
  });
});
