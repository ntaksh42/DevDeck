import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { postPullRequestComment, type PrThread } from "@/lib/azdoCommands";
import { demoListInboxItems, demoSetInboxItemState, resetDemoInbox } from "@/lib/demo/actionInbox";
import { pushToast } from "@/lib/toast";
import { InboxView } from "./InboxView";
import { openList, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));
vi.mock("@/lib/toast", async (original) => ({
  ...(await original<typeof import("@/lib/toast")>()),
  pushToast: vi.fn(),
}));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  postPullRequestComment: vi.fn(),
}));

beforeEach(() => {
  localStorage.clear();
  resetDemoInbox();
  vi.mocked(pushToast).mockClear();
  vi.mocked(postPullRequestComment).mockReset();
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
  const trigger = await screen.findByRole("button", { name: /^Reply to / });
  fireEvent.click(trigger);
  const input = await screen.findByPlaceholderText(/^Reply to /);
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
  await waitFor(() => expect(storedRows(list)).toHaveLength(6));
  expect(screen.getByDisplayValue("half-written reply")).toBeTruthy();
});

it("leaves focus in the next item's reply box when an earlier reply finishes posting", async () => {
  let finish!: (thread: PrThread) => void;
  vi.mocked(postPullRequestComment).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  renderWithClient();
  const list = await openList();
  const first = await openReply(list, "!42", "first reply");
  fireEvent.keyDown(first, { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(postPullRequestComment).toHaveBeenCalledTimes(1));
  const second = await openReply(list, "!189", "second reply");
  second.focus();
  await act(async () => {
    finish({} as PrThread);
    await new Promise((resolve) => window.setTimeout(resolve, 20));
  });
  await waitFor(() => expect(storedRows(list)).toHaveLength(6));
  expect(screen.getByDisplayValue("second reply")).toBe(document.activeElement);
  // Wait for the stored state so it does not land after the next test resets the demo.
  expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
});

it("reports a reply that fails after moving to another item", async () => {
  let fail!: (error: Error) => void;
  vi.mocked(postPullRequestComment).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  renderWithClient();
  const list = await openList();
  const input = await openReply(list, "!42", "lost reply");
  fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(postPullRequestComment).toHaveBeenCalledTimes(1));
  fireEvent.click(rowFor(list, "!189"));
  await screen.findByRole("heading", { name: /!189/ });
  await act(async () => {
    fail(new Error("offline"));
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
  expect(rowFor(list, "!42")).toBeTruthy();
  expect(pushToast).toHaveBeenCalledWith(expect.stringContaining("offline"), expect.any(Function));

  // The reply box is gone with its text, so Retry posts the same reply.
  vi.mocked(postPullRequestComment).mockResolvedValueOnce({} as PrThread);
  await act(async () => vi.mocked(pushToast).mock.calls[0][1]?.());
  expect(vi.mocked(postPullRequestComment).mock.calls[1][0]).toMatchObject({ pullRequestId: 42, content: "lost reply" });
});
