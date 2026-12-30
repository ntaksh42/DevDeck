import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { NAVIGATE_PULL_REQUEST_EVENT } from "@/lib/crossLinks";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => resetDemoInbox());
afterEach(() => { cleanup(); resetAgentPanelState(); });

const preview = () => within(screen.getByRole("region", { name: "Selected item" }));

describe("Inbox assignments", () => {
  it("lists assigned work items under Assign and requested reviews under Review", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(screen.getByRole("radio", { name: "Assign" }));
    expect(storedRows(list)).toHaveLength(1);
    expect(rowFor(list, "#118").textContent).toContain("Dave Kim");
    fireEvent.click(screen.getByRole("radio", { name: "Review" }));
    expect(storedRows(list)).toHaveLength(1);
    expect(rowFor(list, "!101").textContent).toContain("Alice Johnson");
  });

  it("opens an assigned work item with its description and a comment box", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#118"));
    expect(await preview().findByRole("region", { name: "Description" })).toBeTruthy();
    expect(preview().getByPlaceholderText("Comment…")).toBeTruthy();
    expect(await preview().findByTitle("Description")).toBeTruthy();
    // A comment is read from its conversation, so there only the first lines are shown.
    fireEvent.click(rowFor(list, "#123"));
    await screen.findByRole("heading", { name: /#123/ });
    expect(await preview().findByRole("button", { name: /^Show full description/ })).toBeTruthy();
    expect(preview().queryByTitle("Description")).toBeNull();
  });

  it("opens a requested review with its description and leads to the pull request", async () => {
    const opened = vi.fn();
    window.addEventListener(NAVIGATE_PULL_REQUEST_EVENT, opened);
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!101"));
    expect(await preview().findByRole("region", { name: "Description" })).toBeTruthy();
    expect(preview().getByText(/review is requested/)).toBeTruthy();
    expect(preview().queryByText(/no longer on the pull request/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Open diff/ }));
    expect(opened).toHaveBeenCalledTimes(1);
    // The Inbox is there again when the diff closes.
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ pullRequestId: 101, stayInView: true });
    window.removeEventListener(NAVIGATE_PULL_REQUEST_EVENT, opened);
  });

  it("offers no reply reminder on a requested review, which has no comment to wait on", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!101"));
    fireEvent.keyDown(list, { key: "w" });
    expect(screen.queryByText("Remind if no reply by")).toBeNull();
    fireEvent.click(rowFor(list, "#118"));
    fireEvent.keyDown(list, { key: "w" });
    expect(screen.getByText("Remind if no reply by")).toBeTruthy();
  });
});
