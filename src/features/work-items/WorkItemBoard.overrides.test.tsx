import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getAppSettings, setWorkItemsState, type WorkItemSummary } from "@/lib/azdoCommands";
import { WorkItemBoard } from "./WorkItemBoard";

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  getAppSettings: vi.fn(async () => ({ readOnlyValidationModeEnabled: false })),
  listWorkItemTypeStates: vi.fn(async () => ["New", "Active", "Resolved"]),
  setWorkItemsState: vi.fn(async () => [{ id: 1, error: null }]),
}));

const focusPrimaryPreview = vi.fn();
vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils")>()),
  focusPrimaryPreview: () => focusPrimaryPreview(),
}));

afterEach(cleanup);

function item(state: string): WorkItemSummary {
  return {
    organizationId: "org",
    projectId: "proj",
    projectName: "Proj",
    id: 1,
    title: "Item 1",
    workItemType: "Bug",
    state,
    assignedTo: null,
    changedDate: null,
    webUrl: null,
    tags: null,
    extraFields: [],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
  };
}

describe("WorkItemBoard", () => {
  it("shows the refetched state once a move has been saved", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const board = (results: WorkItemSummary[]) => (
      <QueryClientProvider client={client}>
        <WorkItemBoard list="list" organizationId="org" projectId="proj" results={results} />
      </QueryClientProvider>
    );
    const { rerender } = render(board([item("New")]));
    const group = await screen.findByRole("group", { name: /Work item board/ });
    await screen.findByRole("listbox", { name: "New (1)" });

    fireEvent.keyDown(group, { key: "ArrowRight", shiftKey: true });
    await screen.findByRole("listbox", { name: "Active (1)" });

    // Later changed elsewhere (e.g. in the preview); the refetch says Resolved.
    rerender(board([item("Resolved")]));
    await waitFor(() => expect(screen.getByRole("listbox", { name: "Resolved (1)" })).toBeTruthy());
  });

  it("auto-selects the first populated column and toggles empty columns", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <WorkItemBoard list="list" organizationId="org" projectId="proj" results={[item("Resolved")]} />
      </QueryClientProvider>,
    );
    await screen.findByRole("listbox", { name: "Resolved (1)" });
    // Empty columns New and Active are shown initially and can be hidden.
    const toggle = screen.getByRole("button", { name: /Hide empty \(2\)/ });
    fireEvent.click(toggle);
    expect(screen.queryByRole("listbox", { name: "New (0)" })).toBeNull();
    expect(screen.getByRole("listbox", { name: "Resolved (1)" })).toBeTruthy();
  });

  it("does not intercept Enter on a card's work item ID button", async () => {
    focusPrimaryPreview.mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <WorkItemBoard
          list="list"
          organizationId="org"
          projectId="proj"
          results={[{ ...item("New"), webUrl: "https://dev.azure.com/org/proj/_workitems/edit/1" }]}
        />
      </QueryClientProvider>,
    );

    const idButton = await screen.findByRole("button", { name: "#1" });
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    idButton.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(focusPrimaryPreview).not.toHaveBeenCalled();

    const card = screen.getByRole("option", { name: /Item 1/ });
    const cardEnter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    card.dispatchEvent(cardEnter);
    expect(cardEnter.defaultPrevented).toBe(true);
    expect(focusPrimaryPreview).toHaveBeenCalledTimes(1);
  });

  it("disables dragging and Shift+Arrow column moves in read-only mode", async () => {
    vi.mocked(getAppSettings).mockResolvedValueOnce({ readOnlyValidationModeEnabled: true } as Awaited<ReturnType<typeof getAppSettings>>);
    vi.mocked(setWorkItemsState).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <WorkItemBoard list="list" organizationId="org" projectId="proj" results={[item("New")]} />
      </QueryClientProvider>,
    );

    const card = await screen.findByRole("option", { name: /Item 1/ });
    await waitFor(() => expect(card.getAttribute("draggable")).toBe("false"));
    const group = screen.getByRole("group", { name: /Read-only mode/ });

    fireEvent.keyDown(group, { key: "ArrowRight", shiftKey: true });
    expect(screen.getByRole("listbox", { name: "New (1)" })).toBeTruthy();
    expect(setWorkItemsState).not.toHaveBeenCalled();

    const activeColumn = screen.getByRole("listbox", { name: "Active (0)" });
    fireEvent.drop(activeColumn, { dataTransfer: { getData: () => "org:proj:1" } });
    expect(screen.getByRole("listbox", { name: "New (1)" })).toBeTruthy();
    expect(setWorkItemsState).not.toHaveBeenCalled();
  });
});
