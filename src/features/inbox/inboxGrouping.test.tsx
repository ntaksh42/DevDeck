import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { postPullRequestComment, type PrThread } from "@/lib/azdoCommands";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  postPullRequestComment: vi.fn(async () => ({}) as PrThread),
}));

beforeEach(() => {
  localStorage.clear();
  resetDemoInbox();
  vi.mocked(postPullRequestComment).mockClear();
});

afterEach(() => {
  cleanup();
  resetAgentPanelState();
});

describe("Inbox kind grouping and folding", () => {
  it("groups open items by kind, collapses sections with a preview, and persists state", async () => {
    renderView();
    const list = await openList();
    expect(screen.getByRole("button", { name: /^Mentions \(3\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Failed pipelines \(1\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Replies \(1\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Assigned \(2\)/ })).toBeTruthy();

    const assignedHeader = screen.getByRole("button", { name: /^Assigned \(2\)/ });
    fireEvent.click(assignedHeader);
    await waitFor(() => expect(storedRows(list)).toHaveLength(5));
    expect(assignedHeader.getAttribute("aria-expanded")).toBe("false");
    expect(assignedHeader.textContent).toContain("#118");

    // Collapsed state persists across remounts.
    cleanup();
    renderView();
    const reloaded = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => expect(storedRows(reloaded)).toHaveLength(5));
    expect(screen.getByRole("button", { name: /^Assigned \(2\)/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("toggles between kind sections and flat mode with B and hides sections when filtered to one group", async () => {
    renderView();
    const list = await openList();
    expect(list.querySelector('[data-inbox-section="mentions"]')).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Mentions" }));
    expect(list.querySelector('[data-inbox-section="mentions"]')).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(list.querySelector('[data-inbox-section="mentions"]')).toBeTruthy();

    fireEvent.keyDown(list, { key: "b" });
    await waitFor(() => expect(list.querySelector('[data-inbox-section="mentions"]')).toBeNull());
    expect((screen.getByLabelText("Group inbox items by") as HTMLSelectElement).value).toBe("none");

    // Done defaults to flat mode independently of Open.
    fireEvent.keyDown(list, { key: "b" });
    await waitFor(() => expect(list.querySelector('[data-inbox-section="mentions"]')).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Done 0" }));
    expect((screen.getByLabelText("Group inbox items by") as HTMLSelectElement).value).toBe("none");
  });

  it("posts Reply only while keeping the Inbox item open", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.click(await screen.findByRole("button", { name: /^Reply to / }));
    const input = await screen.findByPlaceholderText(/^Reply to /);
    fireEvent.change(input, { target: { value: "Checking now." } });
    fireEvent.click(screen.getByRole("button", { name: "Reply only" }));
    await waitFor(() => expect(postPullRequestComment).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(list).getAllByRole("option")).toHaveLength(7));
    expect(rowFor(list, "!42")).toBeTruthy();
  });
});
