import { request } from "./http.js";
import type { Message } from "./messages.js";

export interface SenderSettings {
  slackWebhookUrl: string;
  githubToken: string;
  /** Such as owner/name. */
  githubRepo: string;
}

export interface Sender {
  /** Whether messages are only recorded, not delivered. */
  isMock: boolean;
  /** Rejects when the message could not be delivered. */
  send(message: Message): Promise<void>;
}

// Must stay well within the lock, and within the 15 s that Compose allows for a clean shutdown.
const TIMEOUT_MS = 10 * 1000;

/** Creates a sender for Slack and GitHub, or one for mock mode when there are no settings. */
export function createSender(settings?: SenderSettings): Sender {
  if (!settings) {
    return {
      isMock: true,
      send: async (message) => console.log("Mock mode, not sent:", message),
    };
  }

  const { slackWebhookUrl, githubToken, githubRepo } = settings;
  return {
    isMock: false,
    send: async (message) => {
      if (message.to === "slack") {
        await post("Slack", slackWebhookUrl, { text: message.text });
      } else {
        const { title, body } = message;
        const headers = {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${githubToken}`,
          "X-GitHub-Api-Version": "2022-11-28",
        };
        const url = `https://api.github.com/repos/${githubRepo}/issues`;
        await post("GitHub", url, { title, body }, headers);
      }
    },
  };
}

async function post(
  service: string,
  url: string,
  body: object,
  headers: Record<string, string> = {},
): Promise<void> {
  await request(service, url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    // Following one would turn the POST into a GET, which succeeds without creating anything.
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}
