import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { demoListInboxItems, demoSetInboxItemState, resetDemoInbox } from "@/lib/demo/actionInbox";
import { InboxView } from "./InboxView";
import { openList, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));
beforeEach(() => {
  resetDemoInbox();
});
afterEach(cleanup);

function renderWithClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><InboxView /></QueryClientProvider>);
  return client;
}

async function openReply(list: HTMLElement, row: string, text: string) {
  fireEvent.click(rowFor(list, row));
  await screen.findByRole("heading", { name: new RegExp(row) });
  fireEvent.click(await screen.findByRole("button", { name: "Reply…" }));
  const input = await screen.findByPlaceholderText("Reply…");
  fireEvent.change(input, { target: { value: text } });
  return input;
}

it("keeps a reply being written when a sync changes the rows above its item", async () => {
  const client = renderWithClient();
  const list = await openList();
  await openReply(list, "!103", "half-written reply");
  const top = demoListInboxItems().find((item) => item.subjectId === 42)!;
  demoSetInboxItemState({ ids: [top.id], state: "done" });
  await act(() => client.invalidateQueries({ queryKey: ["actionInbox"] }));
  await waitFor(() => expect(storedRows(list)).toHaveLength(3));
  expect(screen.getByDisplayValue("half-written reply")).toBeTruthy();
});
