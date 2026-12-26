import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { getAppSettings, setActionInboxItemState, updateWorkItemFields } from "@/lib/azdoCommands";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { DEFAULT_DEMO_SETTINGS } from "@/lib/demo/settings";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/azdoCommands")>();
  return {
    ...original,
    getAppSettings: vi.fn(original.getAppSettings),
    setActionInboxItemState: vi.fn(original.setActionInboxItemState),
    updateWorkItemFields: vi.fn(original.updateWorkItemFields),
  };
});

const update = vi.mocked(updateWorkItemFields);

beforeEach(() => resetDemoInbox());
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const preview = () => within(screen.getByRole("region", { name: "Selected item" }));

async function openPickerWithKey() {
  renderView();
  const list = await openList();
  fireEvent.click(rowFor(list, "#118"));
  await preview().findByRole("button", { name: "Change assignee" });
  rowFor(list, "#118").focus();
  fireEvent.keyDown(rowFor(list, "#118"), { key: "a" });
  return { list, search: await preview().findByPlaceholderText("Search assignee…") };
}

describe("Inbox assignee", () => {
  it("reassigns the work item with the keyboard and returns to the row", async () => {
    const { list, search } = await openPickerWithKey();
    fireEvent.change(search, { target: { value: "bob" } });
    const option = await preview().findByRole("button", { name: /Bob/ });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(option);
    fireEvent.click(option);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]).toMatchObject({
      workItemId: 118,
      fields: [{ referenceName: "System.AssignedTo", value: expect.stringMatching(/^Bob .*<bob.*>$/) }],
    });
    await waitFor(() => expect(preview().getByRole("button", { name: "Change assignee" }).textContent).toMatch(/^Bob/));
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "#118")));
    // The next sync finishes it; until then it stays where it is.
    expect(storedRows(list)).toHaveLength(7);
  });

  it("closes with Escape without a change and returns to the row", async () => {
    const { list, search } = await openPickerWithKey();
    fireEvent.keyDown(search, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "#118")));
    expect(preview().queryByPlaceholderText("Search assignee…")).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it("closes with Escape from the name button too", async () => {
    const { list } = await openPickerWithKey();
    const button = preview().getByRole("button", { name: "Change assignee" });
    button.focus();
    fireEvent.keyDown(button, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(rowFor(list, "#118")));
    expect(preview().queryByPlaceholderText("Search assignee…")).toBeNull();
  });

  it("keeps the item's shortcuts from running while a name is focused", async () => {
    const { search } = await openPickerWithKey();
    fireEvent.change(search, { target: { value: "bob" } });
    fireEvent.keyDown(await preview().findByRole("button", { name: /Bob/ }), { key: "e" });
    expect(vi.mocked(setActionInboxItemState)).not.toHaveBeenCalled();
  });

  it("shows why a change failed and keeps the old name", async () => {
    update.mockRejectedValueOnce(new Error("no permission"));
    const { search } = await openPickerWithKey();
    const before = preview().getByRole("button", { name: "Change assignee" }).textContent;
    fireEvent.change(search, { target: { value: "carol" } });
    fireEvent.click(await preview().findByRole("button", { name: /Carol/ }));
    expect((await preview().findByRole("alert")).textContent).toContain("no permission");
    expect(preview().getByRole("button", { name: "Change assignee" }).textContent).toBe(before);
  });

  it("offers no change in read-only mode", async () => {
    vi.mocked(getAppSettings).mockResolvedValue({ ...DEFAULT_DEMO_SETTINGS, readOnlyValidationModeEnabled: true });
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#118"));
    await preview().findByTitle("Assigned to");
    expect(preview().queryByRole("button", { name: "Change assignee" })).toBeNull();
    fireEvent.keyDown(rowFor(list, "#118"), { key: "a" });
    expect(preview().queryByPlaceholderText("Search assignee…")).toBeNull();
  });
});
