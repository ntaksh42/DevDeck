import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import * as commands from "@/lib/azdoCommands";
import { demoListInboxItems, resetDemoInbox } from "@/lib/demo/actionInbox";
import { getSnapshot } from "@/lib/toast";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => resetDemoInbox());
afterEach(() => { cleanup(); resetAgentPanelState(); vi.restoreAllMocks(); });

const voteResult = { id: "me", displayName: "Me", vote: 10, voteLabel: "Approved", isRequired: true, isMe: true } as commands.PrReviewer;
const votes = () => within(screen.getByRole("group", { name: "Your vote" }));

/** Votes work once the pull request on screen has loaded. */
async function openReview(list: HTMLElement) {
  fireEvent.click(rowFor(list, "!101"));
  await waitFor(() => expect((votes().getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(false));
}

describe("Inbox review requests", () => {
  it("votes with the My Reviews keys, finishes the item and selects the next row", async () => {
    const vote = vi.spyOn(commands, "submitPullRequestVote").mockResolvedValue(voteResult);
    renderView();
    const list = await openList();
    await openReview(list);
    fireEvent.keyDown(rowFor(list, "!101"), { key: "a" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(6));
    expect(vote).toHaveBeenCalledTimes(1);
    expect(vote.mock.calls[0][0]).toMatchObject({ repositoryId: "api-gateway", pullRequestId: 101, vote: 10 });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "CI")));
    expect(screen.queryByRole("group", { name: "Your vote" })).toBeNull();
    await waitFor(() => expect(demoListInboxItems({ state: "done" }).map((item) => item.subjectId)).toEqual([101]));
  });

  it("keeps the item when the vote fails", async () => {
    vi.spyOn(commands, "submitPullRequestVote").mockRejectedValue(new Error("denied"));
    renderView();
    const list = await openList();
    await openReview(list);
    fireEvent.click(votes().getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(getSnapshot().map((toast) => toast.message)).toContain("Could not vote on !101: denied"));
    expect(storedRows(list)).toHaveLength(7);
    expect(demoListInboxItems({ state: "done" })).toHaveLength(0);
  });

  it("marks with X while rows are marked, instead of rejecting", async () => {
    const vote = vi.spyOn(commands, "submitPullRequestVote").mockResolvedValue(voteResult);
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#118"));
    fireEvent.keyDown(list, { key: "x" });
    await openReview(list);
    fireEvent.keyDown(list, { key: "x" });
    expect(await screen.findByText(/2 marked/)).toBeTruthy();
    expect(vote).not.toHaveBeenCalled();
  });

  it("shows a comment and the request on one pull request as one row, which stays for the vote after the reply", async () => {
    // The demo's reply on !103 comes with a request to review it.
    const items = demoListInboxItems();
    const reply = items.find((item) => item.subjectId === 103)!;
    const request = items.find((item) => item.subjectId === 101)!;
    Object.assign(request, { subjectId: 103, title: reply.title });
    renderView();
    const list = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(6));
    fireEvent.click(rowFor(list, "!103"));
    const box = await screen.findByPlaceholderText(/^Reply to /);
    expect(votes().getByRole("button", { name: "Approve" })).toBeTruthy();
    fireEvent.change(box, { target: { value: "ok" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(demoListInboxItems({ state: "done" }).map((item) => item.id)).toEqual([reply.id]));
    await waitFor(() => expect(screen.queryByPlaceholderText(/^Reply to /)).toBeNull());
    expect(storedRows(list)).toHaveLength(6);
    expect(rowFor(list, "!103").getAttribute("aria-selected")).toBe("true");
    expect(votes().getByRole("button", { name: "Approve" })).toBeTruthy();
    // Done finishes everything the row stands for.
    fireEvent.keyDown(rowFor(list, "!103"), { key: "e" });
    await waitFor(() => expect(demoListInboxItems({ state: "done" })).toHaveLength(2));
  });
});

describe("a new comment while a reply is being written", () => {
  const items = demoListInboxItems;
  const add = (from: number, change: Partial<commands.InboxItem>) => {
    const read = commands.listActionInboxItems;
    const added = { ...items().find((item) => item.id === from)!, detectedAt: new Date().toISOString(), ...change };
    vi.spyOn(commands, "listActionInboxItems").mockImplementation(async (input) => [added, ...await read(input)]);
  };

  it("keeps the row, the thread and the draft when another thread of the pull request gets a comment", async () => {
    Object.assign(items().find((item) => item.subjectId === 101)!, { subjectId: 103 });
    const client = renderView();
    const list = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(6));
    fireEvent.click(rowFor(list, "!103"));
    fireEvent.change(await screen.findByPlaceholderText(/^Reply to /), { target: { value: "half" } });
    add(4, { id: 90, threadId: 2, snippet: "another thread" });
    await act(() => client.invalidateQueries({ queryKey: ["actionInbox"] }));
    expect(storedRows(list)).toHaveLength(6);
    await waitFor(() => expect(rowFor(list, "!103").textContent).toContain("2 new"));
    expect(rowFor(list, "!103").getAttribute("aria-selected")).toBe("true");
    expect((screen.getByPlaceholderText(/^Reply to /) as HTMLTextAreaElement).value).toBe("half");
  });

  it("keeps the comment being written on an assigned work item when it gets its first mention", async () => {
    const client = renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#118"));
    fireEvent.change(await screen.findByPlaceholderText("Comment…"), { target: { value: "half" } });
    add(7, { id: 91, subjectId: 118, title: items().find((item) => item.subjectId === 118)!.title });
    await act(() => client.invalidateQueries({ queryKey: ["actionInbox"] }));
    await waitFor(() => expect(rowFor(list, "#118").textContent).toContain("影響範囲"));
    expect(rowFor(list, "#118").getAttribute("aria-selected")).toBe("true");
    expect((screen.getByPlaceholderText("Comment…") as HTMLTextAreaElement).value).toBe("half");
  });
});

describe("Inbox assignments", () => {
  it("starts the work with S and finishes the item", async () => {
    const read = commands.getWorkItemPreview;
    vi.spyOn(commands, "getWorkItemPreview").mockImplementation(async (input) => ({ ...await read(input), state: "New" }));
    const update = vi.spyOn(commands, "updateWorkItemFields");
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#118"));
    await screen.findByRole("button", { name: /^Start/ });
    fireEvent.keyDown(rowFor(list, "#118"), { key: "s" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(6));
    expect(update.mock.calls[0][0]).toMatchObject({
      workItemId: 118,
      fields: [{ referenceName: "System.State", value: "Active" }],
    });
    await waitFor(() => expect(demoListInboxItems({ state: "done" }).map((item) => item.subjectId)).toEqual([118]));
  });

  it("offers no Start on work that is already active", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#118"));
    await screen.findByRole("button", { name: "Change assignee" });
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
  });
});
