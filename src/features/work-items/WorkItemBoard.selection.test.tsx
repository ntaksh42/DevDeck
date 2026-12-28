import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { listWorkItemTypeStates, setWorkItemsState, type WorkItemSummary } from "@/lib/azdoCommands";
import { WorkItemBoard } from "./WorkItemBoard";

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  listWorkItemTypeStates: vi.fn(),
  setWorkItemsState: vi.fn(),
}));

// Rendered once per card render, so its calls count them.
const badge = vi.hoisted(() => vi.fn(() => null));
vi.mock("./LinkedPullRequestBadge", () => ({ LinkedPullRequestBadge: badge }));

beforeEach(() => {
  vi.mocked(listWorkItemTypeStates).mockReset().mockResolvedValue(["New", "Active", "Resolved"]);
  vi.mocked(setWorkItemsState)
    .mockReset()
    .mockImplementation(async ({ workItemIds }) => workItemIds.map((id) => ({ id, error: null })));
});
afterEach(cleanup);

function item(id: number, state = "New"): WorkItemSummary {
  return {
    organizationId: "org",
    projectId: "proj",
    projectName: "Proj",
    id,
    title: `Item ${id}`,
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

function renderBoard(initial: WorkItemSummary[], autoFocus = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const board = (results: WorkItemSummary[]) => (
    <QueryClientProvider client={client}>
      <WorkItemBoard list="list" organizationId="org" projectId="proj" results={results} autoFocus={autoFocus} />
    </QueryClientProvider>
  );
  const view = render(board(initial));
  return { rerender: (results: WorkItemSummary[]) => view.rerender(board(results)) };
}

const findBoard = () => screen.findByRole("group", { name: /Work item board/ });
const selectedCard = () => document.querySelector('[role="option"][aria-selected="true"]')?.textContent;

describe("WorkItemBoard selection", () => {
  it("keeps the same card selected when a refetch reorders the column", async () => {
    const { rerender } = renderBoard([item(1), item(2), item(3)]);
    fireEvent.keyDown(await findBoard(), { key: "ArrowDown" });
    expect(selectedCard()).toContain("Item 2");

    // Newest change first: another item jumps to the top.
    rerender([item(3), item(1), item(2)]);
    expect(selectedCard()).toContain("Item 2");
    fireEvent.keyDown(await findBoard(), { key: "ArrowRight", shiftKey: true });
    await waitFor(() => expect(setWorkItemsState).toHaveBeenCalled());
    expect(vi.mocked(setWorkItemsState).mock.calls[0]![0].workItemIds).toEqual([2]);
  });

  it("focuses the board once the state columns have loaded", async () => {
    let resolveStates: (states: string[]) => void = () => undefined;
    vi.mocked(listWorkItemTypeStates).mockReturnValue(
      new Promise((resolve) => {
        resolveStates = resolve;
      }),
    );
    renderBoard([item(1)], true);
    expect(screen.getByText("Loading board…")).toBeTruthy();
    act(() => resolveStates(["New", "Active"]));
    const board = await findBoard();
    await waitFor(() => expect(document.activeElement).toBe(board));
  });

  it("scrolls to and focuses a card outside the rendered window", async () => {
    renderBoard(Array.from({ length: 200 }, (_, index) => item(index + 1)));
    const board = await findBoard();
    fireEvent.keyDown(board, { key: "End" });
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Item 200"));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Item 1"));
  });

  it("renders only the cards whose selection changed on a key press", async () => {
    renderBoard(Array.from({ length: 200 }, (_, index) => item(index + 1)));
    const board = await findBoard();
    await act(async () => undefined);
    badge.mockClear();
    fireEvent.keyDown(board, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Item 2"));
    expect(badge.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("keeps the keyboard on the board when the focused card scrolls out of the window", async () => {
    renderBoard(Array.from({ length: 200 }, (_, index) => item(index + 1)));
    const board = await findBoard();
    fireEvent.keyDown(board, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement?.textContent).toContain("Item 2"));
    const column = screen.getByRole("listbox", { name: "New (200)" });
    column.scrollTop = 9800;
    fireEvent.scroll(column);
    await waitFor(() => expect(document.activeElement).toBe(board));
  });

  it("saves consecutive moves of one card in order and keeps it in the last column", async () => {
    const settle: (() => void)[] = [];
    vi.mocked(setWorkItemsState).mockImplementation(
      ({ workItemIds }) =>
        new Promise((resolve) => {
          settle.push(() => resolve(workItemIds.map((id) => ({ id, error: null }))));
        }),
    );
    const { rerender } = renderBoard([item(1)]);
    const board = await findBoard();
    fireEvent.keyDown(board, { key: "ArrowRight", shiftKey: true });
    await screen.findByRole("listbox", { name: "Active (1)" });
    fireEvent.keyDown(board, { key: "ArrowRight", shiftKey: true });
    await screen.findByRole("listbox", { name: "Resolved (1)" });
    // The second request must not overtake the first one.
    await waitFor(() => expect(settle).toHaveLength(1));

    await act(async () => settle[0]!());
    rerender([item(1, "Active")]);
    await screen.findByRole("listbox", { name: "Resolved (1)" });
    await waitFor(() => expect(settle).toHaveLength(2));
    await act(async () => settle[1]!());
    expect(vi.mocked(setWorkItemsState).mock.calls.map(([input]) => input.state)).toEqual([
      "Active",
      "Resolved",
    ]);
  });
});
