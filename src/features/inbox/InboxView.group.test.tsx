import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { demoListInboxItems, resetDemoInbox } from "@/lib/demo/actionInbox";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => resetDemoInbox());
afterEach(() => { cleanup(); resetAgentPanelState(); });

const groupButton = (name: string) => screen.getByRole("radio", { name });

describe("Inbox comment groups", () => {
  it("lists the open items under Mention, Assign, Review and Failed, and the filtered ones without headings", async () => {
    renderView();
    const list = await openList();
    const headings = () => [...list.querySelectorAll("[data-inbox-section]")].map((heading) => heading.textContent);
    expect(headings()).toEqual(["Mention4", "Assign1", "Review1", "Failed1"]);
    fireEvent.click(groupButton("Assign"));
    expect(headings()).toEqual([]);
  });

  it("shows the counts in the tab strip and the Claude verdict on rows that have notes", async () => {
    renderView();
    const list = await openList();
    expect(screen.getAllByRole("radio").map((button) => button.textContent)).toEqual(["All 7", "Mention 4", "Assign 1", "Review 1"]);
    expect(rowFor(list, "!42").textContent).toContain("Fix first");
    expect(rowFor(list, "#123").textContent).toContain("Reply");
    expect(rowFor(list, "!103").querySelector('[title="Verdict by Claude"]')).toBeNull();
    expect(rowFor(list, "#123").querySelector('[title="Verdict by Claude"]')?.textContent).toBe("Reply");
  });

  it("puts replies with the mentions", async () => {
    renderView();
    const list = await openList();
    expect(groupButton("All").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(groupButton("Mention"));
    expect(storedRows(list)).toHaveLength(4);
    expect(rowFor(list, "!42").textContent).toContain("null 扱いの補足");
    expect(rowFor(list, "!103")).toBeTruthy();
    fireEvent.click(groupButton("Review"));
    expect(storedRows(list)).toHaveLength(1);
    expect(rowFor(list, "!101")).toBeTruthy();
    fireEvent.click(groupButton("All"));
    expect(storedRows(list)).toHaveLength(7);
    expect(demoListInboxItems({ state: "done" })).toHaveLength(0);
  });

  it("drops hidden marks so Done and Undo only change visible conversations", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#118"));
    fireEvent.keyDown(list, { key: "x" });
    fireEvent.click(groupButton("Mention"));
    expect(screen.queryByText(/marked \(Esc/)).toBeNull();
    fireEvent.keyDown(groupButton("Mention"), { key: "Enter" });
    fireEvent.keyDown(list, { key: "e" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(3));
    expect(demoListInboxItems({ state: "open" }).some((entry) => entry.id === 2)).toBe(true);
    await waitFor(() => expect(demoListInboxItems({ state: "done" })).toHaveLength(1));
    await screen.findByRole("button", { name: "Done 1" });
    fireEvent.keyDown(list, { key: "u" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(4));
    await screen.findByRole("button", { name: "Done 0" });
    fireEvent.click(groupButton("All"));
    await waitFor(() => expect(storedRows(list)).toHaveLength(7));
  });

  it("supports keyboard switching, row navigation and filtering Done without changing hidden items", async () => {
    renderView();
    const list = await openList();
    groupButton("All").focus();
    fireEvent.keyDown(groupButton("All"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(groupButton("Mention"));
    expect(storedRows(list)).toHaveLength(4);
    fireEvent.keyDown(groupButton("Mention"), { key: "Enter" });
    await waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.keyDown(list, { key: "e" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: /^Done \d/ }));
    await waitFor(() => expect(storedRows(list)).toHaveLength(1));
    fireEvent.keyDown(groupButton("Mention"), { key: "ArrowRight" });
    expect(storedRows(list)).toHaveLength(0);
    expect(screen.getByText("No items match the filter.")).toBeTruthy();
    expect(demoListInboxItems({ state: "done" })).toHaveLength(1);
  });
});
