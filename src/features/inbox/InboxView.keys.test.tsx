import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { NAVIGATE_PULL_REQUEST_EVENT } from "@/lib/crossLinks";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { openList, openRow, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => {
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
    expect(storedRows(list)).toHaveLength(4);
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

  it("closes the open row with ArrowLeft, reads on as plain rows, and opens one with Enter", async () => {
    renderView();
    const list = await openList();
    openRow(list, "!42");
    const reply = await screen.findByPlaceholderText(/^Reply to /);
    fireEvent.change(reply, { target: { value: "not sent yet" } });
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    // Closing keeps what was written.
    expect(screen.queryByRole("heading", { name: /!42/ })).toBeNull();
    fireEvent.keyDown(list, { key: "Enter" });
    expect(screen.getByRole("heading", { name: /!42/ })).toBeTruthy();
    expect(screen.getByDisplayValue("not sent yet")).toBeTruthy();

    fireEvent.keyDown(list, { key: "ArrowLeft" });
    fireEvent.keyDown(list, { key: "j" });
    await waitFor(() => expect(rowFor(list, "#123").getAttribute("aria-selected")).toBe("true"));
    expect(screen.queryByRole("region", { name: "Open item" })).toBeNull();
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(await screen.findByRole("heading", { name: /#123/ })).toBeTruthy();
    // On an open row Enter moves into the details, Escape comes back.
    fireEvent.keyDown(list, { key: "Enter" });
    const detail = screen.getByRole("region", { name: "Open item" });
    expect(document.activeElement).toBe(detail);
    fireEvent.keyDown(detail, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "#123")));
  });

  it("closes the open row with a second click, the Close button, and Escape from the reply box", async () => {
    renderView();
    const list = await openList();
    const details = () => screen.queryByRole("region", { name: "Open item" });
    fireEvent.click(rowFor(list, "!189"));
    expect(details()).not.toBeNull();
    fireEvent.click(rowFor(list, "!189"));
    expect(details()).toBeNull();

    fireEvent.click(rowFor(list, "!189"));
    fireEvent.click(await screen.findByRole("button", { name: /^Close/ }));
    expect(details()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "!189")));

    fireEvent.click(rowFor(list, "!189"));
    fireEvent.keyDown(await screen.findByPlaceholderText(/^Reply to /), { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "!189")));
    expect(details()).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(details()).toBeNull();
  });

  it("opens a closed row and focuses its reply box with M once it has loaded", async () => {
    renderView();
    const list = await openList();
    openRow(list, "!42");
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    fireEvent.keyDown(list, { key: "End" });
    await waitFor(() => expect(rowFor(list, "!189").getAttribute("aria-selected")).toBe("true"));
    fireEvent.keyDown(list, { key: "m" });
    await waitFor(() => expect((document.activeElement as HTMLTextAreaElement).placeholder).toMatch(/^Reply to /));
    // Esc leaves the box for its row.
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "!189")));
  });

  it("finishes the item with E while focus is in its details, but not while writing", async () => {
    renderView();
    const list = await openList();
    openRow(list, "!42");
    fireEvent.keyDown(await screen.findByPlaceholderText(/^Reply to /), { key: "e" });
    expect(storedRows(list)).toHaveLength(4);
    fireEvent.keyDown(screen.getByRole("region", { name: "Open item" }), { key: "e" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(3));
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
  });

  it("ignores the second click of a double click on whatever moved under the pointer", async () => {
    renderView();
    const list = await openList();
    const opened = vi.fn();
    window.addEventListener(NAVIGATE_PULL_REQUEST_EVENT, opened);
    fireEvent.click(rowFor(list, "!189"), { detail: 1 });
    const done = await screen.findByRole("button", { name: /^Done E/ });
    fireEvent.click(done, { detail: 2 });
    fireEvent.doubleClick(done);
    window.removeEventListener(NAVIGATE_PULL_REQUEST_EVENT, opened);
    expect(storedRows(list)).toHaveLength(4);
    expect(opened).toHaveBeenCalledTimes(1);
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ pullRequestId: 189 });
  });
});
