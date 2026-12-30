import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  resetDemoInbox();
});
afterEach(() => { cleanup(); resetAgentPanelState(); });

describe("Inbox column filters", () => {
  it("hides rows of an unchecked Type value and clears with one button", async () => {
    renderView();
    const list = await openList();
    const typeButton = screen.getByRole("button", { name: "Filter by Type" });
    fireEvent.click(typeButton);
    fireEvent.click(screen.getByRole("checkbox", { name: "WIT" }));
    await waitFor(() => expect(storedRows(list)).toHaveLength(5));
    expect(() => rowFor(list, "#123")).toThrow();
    expect(screen.getByRole("radio", { name: "All" }).textContent).toBe("All 5");

    fireEvent.click(screen.getByRole("button", { name: "Clear Column filters" }));
    await waitFor(() => expect(storedRows(list)).toHaveLength(7));
  });

  it("returns focus to the column button when the dropdown is dismissed with Escape", async () => {
    renderView();
    await openList();
    const typeButton = screen.getByRole("button", { name: "Filter by Type" });
    typeButton.focus();
    fireEvent.click(typeButton);
    expect(screen.getByPlaceholderText("Search…")).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByPlaceholderText("Search…")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(typeButton));
  });

  it("sorts by type from the header, newest first within a type, and keeps the order for the next visit", async () => {
    localStorage.clear();
    renderView();
    const list = await openList();
    // Switch to flat list to verify global type sorting order across all kinds.
    fireEvent.change(screen.getByLabelText("Group inbox items by"), { target: { value: "none" } });
    const ids = () => storedRows(list).map((row) => row.textContent?.match(/[!#]\d+(?!\d*\.)/)?.[0] ?? "CI");
    expect(ids()).toEqual(["!42", "#123", "!103", "!189", "#118", "!101", "CI"]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Type" }));
    expect(ids()).toEqual(["CI", "!42", "!103", "!189", "!101", "#123", "#118"]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Type" }));
    expect(ids()).toEqual(["#123", "#118", "!42", "!103", "!189", "!101", "CI"]);
    cleanup();
    renderView();
    const again = await openList();
    expect(storedRows(again)[0].textContent).toContain("#123");
    localStorage.clear();
  });
});
