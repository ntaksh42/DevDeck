import { afterEach, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMyReviewsGrid } from "./useMyReviewsGrid";
import { PullRequestResults } from "./PrSearchResults";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const rows = ["Alpha", "Beta", "Keep Gamma", "Keep Delta"].map((title, i) => ({
  title, organizationId: "org", projectId: "p", projectName: "Project",
  repositoryId: "r" + i, repositoryName: "repo" + i, pullRequestId: i + 1,
  creationDate: "2026-01-01T00:00:00Z", sourceRefName: "feature", targetRefName: "main",
  webUrl: null, isDraft: false, approvals: 0, reviewerCount: 0, readyToMerge: false,
  myVote: 0, myVoteLabel: "No vote", createdBy: "John", status: "active", closedDate: null,
}));

function mount(authored: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["activeOrganization"], { id: "org" });
  client.setQueryData(["myReviews", "org"], rows);
  client.setQueryData(["myCreatedPullRequests", "org"], { pullRequests: rows, warnings: [] });
  const { result } = renderHook(() => useMyReviewsGrid({ authored }), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  act(() => result.current.setGroupBy("repository"));
  act(() => {
    result.current.extendSelectionToIndex(1);
    result.current.setSelectedIndex(1);
  });
  expect(result.current.selectedPrs).toHaveLength(2);
  return result;
}

for (const authored of [true, false]) {
  const view = authored ? "My Pull Requests" : "My Reviews";

  it(view + " drops collapsed PRs from batch actions even after reopening", () => {
    const grid = mount(authored);
    const [first, second] = grid.current.sortedPrs;
    act(() => grid.current.toggleSection(first.repositoryId));
    expect(grid.current.selectedPrs).toEqual([second]);
    act(() => grid.current.toggleSection(first.repositoryId));
    expect(grid.current.selectedPrs).toEqual([second]);
  });

  it(view + " starts a new range after filtering out the old anchor", () => {
    const grid = mount(authored);
    act(() => grid.current.setTextFilter("Keep"));
    expect(grid.current.selectedKeys.size).toBe(0);
    expect(grid.current.selectedPrs).toEqual([grid.current.selectedPr]);
    act(() => grid.current.extendSelectionToIndex(1 - grid.current.selectedIndex));
    expect(grid.current.selectedPrs).toHaveLength(2);
  });
}

it("PR Search restores the cursor on append and clears selection styling on Ctrl removal", async () => {
  const client = new QueryClient();
  const results = (count: number) => (
    <QueryClientProvider client={client}>
      <PullRequestResults results={rows.slice(0, count)} loading={false} searched />
    </QueryClientProvider>
  );
  const view = render(results(2));
  const grid = within(await screen.findByRole("grid", { name: "Pull request search results" }));
  const [first, second] = grid.getAllByRole("row").filter(row => row.hasAttribute("aria-selected"));
  second.focus();
  fireEvent.click(second, { shiftKey: true });
  expect(grid.getAllByRole("row", { selected: true })).toHaveLength(2);
  view.rerender(results(3));
  await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  expect(document.activeElement).toBe(second);
  fireEvent.click(second, { ctrlKey: true });
  expect(grid.getAllByRole("row", { selected: true })).toEqual([first]);
  expect(second.tabIndex).toBe(0);
});
