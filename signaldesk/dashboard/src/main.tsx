import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { type Client, liveClient } from "./client";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("The page has no root element");

createRoot(root).render(
  <StrictMode>
    <App client={await chooseClient()} />
  </StrictMode>,
);

async function chooseClient(): Promise<Client> {
  if (import.meta.env.MODE !== "demo") return liveClient;
  // Loaded only here, so that the normal build does not contain the recording.
  const [{ createRecordedClient }, recording] = await Promise.all([
    import("./recordedClient"),
    import("./recording.json"),
  ]);
  return createRecordedClient(recording.default as Parameters<typeof createRecordedClient>[0]);
}
