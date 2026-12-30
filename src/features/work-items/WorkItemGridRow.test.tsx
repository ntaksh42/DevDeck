import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import { WorkItemGridRow } from "./WorkItemGridRow";
import { FollowedWorkItemsProvider, followedWorkItemKey } from "./FollowedWorkItemsContext";
import type { WiSortKey } from "./workItemsGridHelpers";

function item(overrides: Partial<WorkItemSummary> = {}): WorkItemSummary {
  return {
    organizationId: "org",
    projectId: "project",
    projectName: "Project",
    id: 42,
    title: "Fix the dashboard",
    workItemType: "Bug",
    state: "Active",
    assignedTo: null,
    changedDate: null,
    webUrl: null,
    tags: null,
    extraFields: [],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
    ...overrides,
  };
}

function renderRow(
  overrides: Partial<WorkItemSummary>,
  columns: WiSortKey[] = ["title"],
  followed: string[] = [],
) {
  // The row shows a pull request mark backed by a query.
  return render(
    <QueryClientProvider client={new QueryClient()}>
    <FollowedWorkItemsProvider value={new Set(followed)}>
    <WorkItemGridRow
      item={item(overrides)}
      selected={false}
      checked={false}
      unread={false}
      columnTemplate="32px minmax(0, 1fr)"
      visibleColumns={columns}
      extraColumns={[]}
      staleThresholdDays={14}
      rowColorClass={null}
      onSelect={vi.fn()}
      onCheckedChange={vi.fn()}
    />
    </FollowedWorkItemsProvider>
    </QueryClientProvider>,
  );
}

describe("WorkItemGridRow", () => {
  it("tells a stale item by its age, not by an icon in the title", () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const { unmount } = renderRow({ changedDate: daysAgo(20) }, ["title", "changedDate"]);
    expect(screen.getByTitle(/Not updated for 20 days/).className).toContain("text-orange-700");
    expect(screen.queryByRole("img")).toBeNull();
    unmount();

    renderRow({ changedDate: daysAgo(2) }, ["title", "changedDate"]);
    expect(screen.queryByTitle(/Not updated for/)).toBeNull();
  });

  it("labels draft pull requests separately from active pull requests", () => {
    renderRow({ hasActivePullRequest: true, hasDraftPullRequest: true });

    expect(screen.getByRole("img", { name: "Has linked PR (Active)" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Has linked PR (Draft)" })).toBeTruthy();
  });

  it("draws a branch only on indented titles and caps deep paths", () => {
    const { container, unmount } = renderRow({ depth: 15 });
    const cell = container.querySelector<HTMLElement>('[style*="padding-left"]')!;
    expect(cell.style.paddingLeft).toBe("112px");
    expect(cell.querySelector('[aria-hidden="true"].border-l')).toBeTruthy();
    unmount();
    const root = renderRow({ depth: 0 });
    expect(root.container.querySelector('[aria-hidden="true"].border-l')).toBeNull();
  });

  it("renders the state column as a colored pill", () => {
    const { container } = renderRow({ state: "Resolved" }, ["state"]);

    expect(screen.getByText("Resolved")).toBeTruthy();
    expect(container.querySelector(".bg-amber-500")).toBeTruthy();
  });

  it("stars an item on the follow watchlist and not others", () => {
    const { container } = renderRow({}, ["title"], [followedWorkItemKey("org", 42)]);
    expect(container.querySelector('[aria-label="Following"]')).toBeTruthy();
  });

  it("shows no star when the item is not followed", () => {
    const { container } = renderRow({}, ["title"], [followedWorkItemKey("org", 7)]);
    expect(container.querySelector('[aria-label="Following"]')).toBeNull();
  });
});
