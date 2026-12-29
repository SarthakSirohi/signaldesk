// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App";
import type { Client } from "../src/client";
import { createRecordedClient } from "../src/recordedClient";
import type { Incident } from "../src/types";

const incident = (id: string, fields: Partial<Incident> = {}): Incident => ({
  id,
  isOpen: true,
  status: "NEEDS_REVIEW",
  source: "ticket",
  text: `Subject of ${id}\n\nBody of ${id}`,
  ticket: { id, subject: `Subject of ${id}`, body: `Body of ${id}` },
  count: 1,
  firstSeenAt: "2026-12-30T10:00:00Z",
  lastSeenAt: "2026-12-30T10:00:00Z",
  tries: 1,
  classification: { category: "other", priority: "P3", llmConfidence: 0.98, reason: "It is unclear." },
  examples: [
    { id: "ticket-1", category: "other", priority: "P3" },
    { id: "ticket-2", category: "billing", priority: "P1" },
  ],
  agreement: 0.2,
  finalConfidence: 0.59,
  reviewNotice: {},
  ...fields,
});
const clientWith = (incidents: Incident[], changes: Partial<Client> = {}): Client => ({
  ...createRecordedClient({
    recordedAt: "2026-12-30T00:00:00Z",
    health: { status: "ok", dependencies: { kafka: { status: "available" } } },
    incidents,
  }),
  ...changes,
});

beforeEach(() => {
  window.location.hash = "";
  // jsdom has no dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(cleanup);

it("shows what is waiting for a person", async () => {
  render(<App client={clientWith([incident("a"), incident("b", { status: "DONE" })])} />);

  const waiting = await screen.findByRole("button", { name: /1\s*waiting for a person/ });
  await userEvent.click(waiting);

  const list = screen.getByRole("region", { name: "Incidents" });
  expect(await within(list).findByText("Subject of a")).toBeTruthy();
  await vi.waitFor(() => expect(within(list).queryByText("Subject of b")).toBeNull());
});

it("explains why a person has to decide", async () => {
  render(<App client={clientWith([incident("a")])} />);
  await userEvent.click(await screen.findByText("Subject of a"));

  expect(await screen.findByText(/1 of 5 similar past incidents have the same category/)).toBeTruthy();
  expect(screen.getByText(/too low to act without a person/)).toBeTruthy();
});

it("sends only what the reviewer corrected", async () => {
  const review = vi.fn(async () => incident("a", { status: "DONE" }));
  render(<App client={clientWith([incident("a")], { review })} />);
  await userEvent.click(await screen.findByText("Subject of a"));

  await userEvent.selectOptions(await screen.findByLabelText("Category"), "billing");
  await userEvent.click(screen.getByRole("button", { name: "Save correction" }));

  expect(review).toHaveBeenCalledWith("a", { category: "billing" });
});

it("approves without corrections, and then stops asking", async () => {
  render(<App client={clientWith([incident("a")])} />);
  await userEvent.click(await screen.findByText("Subject of a"));

  await userEvent.click(await screen.findByRole("button", { name: "Approve" }));

  expect(await screen.findByText(/A person decided: P3/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
});

it("shows why a review was refused, and lets the reviewer try again", async () => {
  const review = async () => {
    throw new Error("Only NEEDS_REVIEW and FAILED incidents can be reviewed");
  };
  render(<App client={clientWith([incident("a")], { review })} />);
  await userEvent.click(await screen.findByText("Subject of a"));
  await userEvent.click(await screen.findByRole("button", { name: "Approve" }));

  expect((await screen.findByRole("alert")).textContent).toMatch(/can be reviewed/);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Approve" }).disabled).toBe(false);
});

it("submits a ticket", async () => {
  const submitTicket = vi.fn(async () => {});
  render(<App client={clientWith([], { recordedAt: undefined, submitTicket })} />);

  await userEvent.click(await screen.findByRole("button", { name: "Submit a ticket" }));
  await userEvent.type(screen.getByLabelText("Subject"), "Charged twice");
  await userEvent.type(screen.getByLabelText("What happened?"), "Please refund");
  await userEvent.click(screen.getByRole("button", { name: "Submit" }));

  expect(submitTicket).toHaveBeenCalledWith({ subject: "Charged twice", body: "Please refund" });
});

it("says so when the API can't be reached", async () => {
  const list = async () => {
    throw new Error("Can't reach the SignalDesk API");
  };
  render(<App client={clientWith([], { list })} />);

  expect((await screen.findByRole("alert")).textContent).toMatch(/Can't reach the SignalDesk API/);
});

it("pages through more incidents than fit on one page", async () => {
  const many = Array.from({ length: 30 }, (_, index) => incident(`n${index}`));
  render(<App client={clientWith(many)} />);

  expect(await screen.findByText("1–25 of 30")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Older" }));

  expect(await screen.findByText("26–30 of 30")).toBeTruthy();
  expect(await screen.findByText("Subject of n29")).toBeTruthy();
});
