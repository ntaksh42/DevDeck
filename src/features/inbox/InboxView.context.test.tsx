import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { NAVIGATE_WORK_ITEM_EVENT } from "@/lib/crossLinks";
import { snippetLines } from "./InboxCodeSnippet";
import { openList, renderView, rowFor } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  resetDemoInbox();
});

afterEach(() => {
  cleanup();
  resetAgentPanelState();
});

describe("snippetLines", () => {
  it("takes five lines either side, clamped to the file", () => {
    const content = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n");
    expect(snippetLines(content, 10).map((row) => row.number)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(snippetLines(content, 2).map((row) => row.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const end = snippetLines(content, 19);
    expect(end[end.length - 1]).toEqual({ number: 20, text: "line 20" });
  });
});

describe("InboxView context", () => {
  it("shows the commented code, and where the PR stands", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    const context = await screen.findByRole("region", { name: "Context" });
    const commented = await waitFor(() => {
      const row = context.querySelector('[data-commented-line="true"]');
      expect(row).not.toBeNull();
      return row as HTMLElement;
    });
    expect(commented.textContent).toContain("7");
    expect(commented.textContent).toContain("options.refreshIntervalMs ?? 30000");
    expect(within(context).getByTitle("/src/app/dashboard.ts:7").textContent).toBe("src/app/dashboard.ts:7");
    // The diff is opened from the row above, which stays in view.
    expect(within(context).queryByRole("button")).toBeNull();
    expect(screen.getByRole("button", { name: "Open diff" })).toBeTruthy();
    expect(screen.getByTitle("Reviewers").textContent).toContain("required not voted");
  });

  it("shows a work item's parent and the start of its description, whole with d", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#123"));
    expect(await screen.findByRole("button", { name: /#90/ })).toBeTruthy();
    const description = await screen.findByRole("region", { name: "Description" });
    const toggle = within(description).getByRole("button", { name: /^Show full description/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(description).getByText(/Fetch detail fields/).className).toContain("line-clamp-4");
    expect(within(description).queryByTitle("Description")).toBeNull();
    fireEvent.keyDown(list, { key: "d" });
    expect(await within(description).findByTitle("Description")).toBeTruthy();
    expect(within(description).getByRole("button", { name: /^Show less/ }).getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the work item a new comment names under it, and opens it with its number", async () => {
    const opened = vi.fn();
    window.addEventListener(NAVIGATE_WORK_ITEM_EVENT, opened);
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#123"));
    const cards = await screen.findByRole("list", { name: "Work items in this comment" });
    expect(screen.getByRole("article", { name: "Comment by Frank Lee" }).contains(cards)).toBe(true);
    const card = within(cards).getByRole("button", { name: /#118/ });
    await waitFor(() => expect(card.textContent).toMatch(/ · /));
    fireEvent.keyDown(list, { key: card.querySelector("kbd")!.textContent! });
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ workItemId: 118 });
    window.removeEventListener(NAVIGATE_WORK_ITEM_EVENT, opened);
  });

  it("shows Claude's verdict, evidence and reply draft beside the code", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    const notes = await screen.findByRole("region", { name: "Notes by Claude" });
    expect(within(notes).getByText("Fix first")).toBeTruthy();
    // Evidence and the draft's text are folded; the reply button is not.
    expect(within(notes).queryByText("unverified")).toBeNull();
    expect(within(notes).getByRole("button", { name: /Use draft/ })).toBeTruthy();
    fireEvent.click(within(notes).getByRole("button", { name: /Evidence/ }));
    expect(within(notes).getAllByText("src/app/dashboard.ts:7").length).toBeGreaterThan(0);
    expect(within(notes).getByText("unverified")).toBeTruthy();

    // Shift+R puts the draft into the reply box, focused, without sending it.
    fireEvent.keyDown(list, { key: "R", shiftKey: true });
    const reply = (await screen.findByPlaceholderText(/^Reply to /)) as HTMLTextAreaElement;
    await waitFor(() => expect(reply.value).toContain("dashboard.test.ts"));
    await waitFor(() => expect(document.activeElement).toBe(reply));
  });

  it("keeps the same frame while the notes are written or when they failed", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!103"));
    expect(within(await screen.findByRole("region", { name: "Notes by Claude" })).getByText(/Looking into/)).toBeTruthy();
    fireEvent.click(rowFor(list, "!189"));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Notes by Claude" }).textContent).toContain("did not finish"),
    );
  });

  it("puts the reply box right after the conversation and folds the PR description as markdown", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    const context = await screen.findByRole("region", { name: "Context" });
    const reply = await screen.findByRole("button", { name: /^Reply to / });
    const first = screen.getByRole("article", { name: "Comment by Riley Reviewer" });
    const latest = screen.getByRole("article", { name: "Comment by Frank Lee" });
    // Code, then the comments oldest first, then the reply box.
    for (const [before, after] of [[context, first], [first, latest], [latest, reply]]) {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(within(latest).getByText("New")).toBeTruthy();
    expect(within(first).queryByText("New")).toBeNull();
    const folded = await screen.findByRole("region", { name: "Description" });
    expect(within(folded).getByRole("button", { name: /^Show full description/ }).getAttribute("aria-expanded")).toBe("false");
    fireEvent.keyDown(list, { key: "d" });
    const description = await screen.findByRole("region", { name: "Description" });
    expect(await within(description).findByRole("heading", { name: "Summary" })).toBeTruthy();
  });

  it("shows the stored comment before its conversation has loaded", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!103"));
    expect(screen.getByText("Loading the conversation…")).toBeTruthy();
    expect(screen.getByRole("article", { name: "Comment by Grace Kim" }).textContent).toContain("修正しました");
    await waitFor(() => expect(screen.queryByText("Loading the conversation…")).toBeNull());
  });
});
