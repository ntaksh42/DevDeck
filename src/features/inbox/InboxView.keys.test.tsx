import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { NAVIGATE_PULL_REQUEST_EVENT } from "@/lib/crossLinks";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  resetDemoInbox();
});

afterEach(() => {
  cleanup();
  resetAgentPanelState();
});

describe("InboxView keyboard flow", () => {
  it("selects the next row after e and puts the item back with u", async () => {
    renderView();
    const list = await openList();
    const rows = storedRows(list);
    const nextText = rows[1].textContent ?? "";
    fireEvent.click(rows[0]);
    const firstText = rows[0].textContent ?? "";
    fireEvent.keyDown(list, { key: "e" });

    // The next row takes the selection right away and the list keeps focus.
    await waitFor(() => {
      expect(within(list).getByRole("option", { selected: true }).textContent).toBe(nextText);
    });
    await waitFor(() => expect(document.activeElement).toBe(within(list).getByRole("option", { selected: true })));
    expect(screen.getByText("Marked done")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();

    fireEvent.keyDown(list, { key: "u" });
    await waitFor(() => {
      expect(within(list).getByRole("option", { selected: true }).textContent).toBe(firstText);
    });
    expect(storedRows(list)).toHaveLength(7);
    expect(screen.queryByText("Marked done")).toBeNull();
    expect(await screen.findByRole("button", { name: "Done 0" })).toBeTruthy();
  });

  it("resolves and finishes the selected thread with Shift+E", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!189"));
    await screen.findByRole("button", { name: /^Resolve \+ Done/ });
    fireEvent.keyDown(list, { key: "E", shiftKey: true });
    await waitFor(() => {
      expect(storedRows(list).some((row) => row.textContent?.includes("!189"))).toBe(false);
    });
    expect(await screen.findByText("Resolved + done")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
  });

  // ArrowRight goes there through the panes' layout, which jsdom does not have: see inbox-focus.spec.ts.
  it("goes into the conversation with Enter and back to the row with Escape", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#123"));
    fireEvent.keyDown(list, { key: "Enter" });
    const conversation = screen.getByRole("region", { name: "Selected item" });
    await waitFor(() => expect(document.activeElement).toBe(conversation));
    fireEvent.keyDown(conversation, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "#123")));
  });

  it("focuses the reply box with M once the item has loaded", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.keyDown(list, { key: "j" });
    await waitFor(() => expect(rowFor(list, "#123").getAttribute("aria-selected")).toBe("true"));
    fireEvent.keyDown(list, { key: "j" });
    await waitFor(() => expect(rowFor(list, "!189").getAttribute("aria-selected")).toBe("true"));
    fireEvent.keyDown(list, { key: "m" });
    await waitFor(() => expect((document.activeElement as HTMLTextAreaElement).placeholder).toMatch(/^Reply to /));
    // Esc leaves the box for its row.
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "!189")));
  });

  it("finishes the item with E while focus is in its conversation, but not while writing", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.click(await screen.findByRole("button", { name: /^Reply to / }));
    fireEvent.keyDown(await screen.findByPlaceholderText(/^Reply to /), { key: "e" });
    expect(storedRows(list)).toHaveLength(7);
    fireEvent.keyDown(screen.getByRole("region", { name: "Selected item" }), { key: "e" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(6));
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
  });

  it("opens the item in DevDeck on a double click", async () => {
    renderView();
    const list = await openList();
    const opened = vi.fn();
    window.addEventListener(NAVIGATE_PULL_REQUEST_EVENT, opened);
    fireEvent.doubleClick(rowFor(list, "!189"));
    window.removeEventListener(NAVIGATE_PULL_REQUEST_EVENT, opened);
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ pullRequestId: 189 });
  });
});
