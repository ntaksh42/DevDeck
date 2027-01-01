import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getWorkItemPreview, type WorkItemSummary } from "@/lib/azdoCommands";
import { getSnapshot } from "@/lib/toast";
import { WorkItemsGrid } from "./WorkItemsGrid";
import { markWorkItemRead, workItemUnreadKey } from "./workItemUnreadTracking";
import { WI_COLUMN_FILTERS_STORAGE_KEY } from "./workItemsGridHelpers";

const { snoozeItems, updateWorkItemFields } = vi.hoisted(() => ({ snoozeItems: vi.fn(), updateWorkItemFields: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  snoozeItems,
  updateWorkItemFields,
}));

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

function item(id: number, overrides: Partial<WorkItemSummary> = {}): WorkItemSummary {
  return {
    organizationId: "contoso",
    projectId: "demo-project",
    projectName: "Platform",
    id,
    title: `Item ${id}`,
    workItemType: "Bug",
    state: "Active",
    assignedTo: null,
    changedDate: new Date().toISOString(),
    webUrl: null,
    tags: null,
    extraFields: [],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
    ...overrides,
  };
}

function renderGrid(results: WorkItemSummary[], props: Partial<Parameters<typeof WorkItemsGrid>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (rows: WorkItemSummary[]) => (
    <QueryClientProvider client={client}>
      <WorkItemsGrid results={rows} loading={false} searched previewVisible={false} dataUpdatedAt={1} {...props} />
    </QueryClientProvider>
  );
  const utils = render(view(results));
  return { ...utils, update: (rows: WorkItemSummary[]) => utils.rerender(view(rows)) };
}

const rowCount = () => within(screen.getByRole("grid", { name: "Work items" })).queryAllByRole("row").length;

it("keeps a value unchecked when the saved filter also holds a value that is no longer listed", async () => {
  // "Resolved" was picked earlier but no current row has it.
  window.localStorage.setItem(WI_COLUMN_FILTERS_STORAGE_KEY, JSON.stringify({ state: ["Active", "Resolved"] }));
  renderGrid([item(1), item(2, { state: "New" }), item(3, { state: "Closed" })]);
  expect(rowCount()).toBe(1);

  fireEvent.click(screen.getByRole("button", { name: /filter.*state/i }));
  fireEvent.click(screen.getByRole("checkbox", { name: "New" }));

  // Closed was never checked.
  expect(rowCount()).toBe(2);
});

it("shows the rows again when Clear filters ends an empty stale-only list", async () => {
  const old = "2020-01-01T00:00:00Z";
  const { update } = renderGrid([item(1), item(2, { changedDate: old })]);
  fireEvent.click(await screen.findByRole("button", { name: /Stale/ }));
  expect(rowCount()).toBe(1);
  update([item(1), item(2)]);

  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

  expect(rowCount()).toBe(2);
  await waitFor(() => expect(document.activeElement?.closest("[role=grid]")).not.toBeNull());
});

it("reports a failed snooze instead of only saying it worked", async () => {
  snoozeItems.mockRejectedValue({ message: "database is locked" });
  renderGrid([item(1)], { snoozeOrganizationId: "contoso" });
  fireEvent.keyDown(within(screen.getByRole("grid", { name: "Work items" })).getByRole("row"), { key: "z" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /Tomorrow/ }));

  await waitFor(() => expect(getSnapshot().some((toast) => toast.message.includes("database is locked"))).toBe(true));
  expect(screen.queryByText("Snoozed 1 item")).toBeNull();
});

it("does not mark the user's own edit as unread once a refresh brings it back", async () => {
  const original = await getWorkItemPreview({ organizationId: "contoso", projectId: "demo-project", workItemId: 123 });
  const { projectId } = original;
  const saved = { ...original, title: "Renamed", changedDate: "2030-01-01T00:00:00Z" };
  updateWorkItemFields.mockResolvedValue(saved);
  // Already read, which also keeps the demo from marking the first row unread.
  markWorkItemRead(workItemUnreadKey("contoso", 123), original.changedDate);
  const { update } = renderGrid([item(123, { projectId, changedDate: original.changedDate })], { previewVisible: true });
  fireEvent.click(await screen.findByRole("button", { name: "Edit title" }));
  const input = screen.getByRole("textbox", { name: "Edit title" });
  fireEvent.change(input, { target: { value: "Renamed" } });
  fireEvent.keyDown(input, { key: "Enter" });
  const grid = screen.getByRole("grid", { name: "Work items" });
  await within(grid).findByText("Renamed");

  update([item(123, { projectId, title: "Renamed", changedDate: saved.changedDate })]);

  await waitFor(() => expect(within(grid).queryByLabelText("Unread activity")).toBeNull());
});

it("does not steal focus from an open dialog on mount when autoFocus is true", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <div role="dialog" aria-modal="true" aria-label="Command palette">
        <input aria-label="Palette input" autoFocus />
      </div>
    </QueryClientProvider>,
  );
  const paletteInput = screen.getByLabelText("Palette input");
  paletteInput.focus();
  expect(document.activeElement).toBe(paletteInput);

  renderGrid([item(1)], { autoFocus: true });
  expect(document.activeElement).toBe(paletteInput);
});
