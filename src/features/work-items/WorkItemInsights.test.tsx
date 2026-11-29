import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import { WorkItemInsights } from "./WorkItemInsights";

vi.mock("./useWorkItemFields", () => ({
  useExtraColumnLabel: () => (name: string) => (name === "Custom.BugRank" ? "Bug rank" : name),
  useWorkItemFields: () => ({ data: [], isLoading: false, isError: false }),
}));

function item(id: number, assignedTo: string | null, rank: string): WorkItemSummary {
  return {
    organizationId: "o",
    projectId: "p",
    projectName: "Web",
    id,
    title: `Bug ${id}`,
    workItemType: "Bug",
    state: "Active",
    assignedTo,
    changedDate: null,
    webUrl: null,
    tags: null,
    extraFields: [{ referenceName: "Custom.BugRank", value: rank }],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
  };
}

afterEach(cleanup);

describe("WorkItemInsights", () => {
  const results = [item(1, "Aki", "A"), item(2, "Aki", "B"), item(3, null, "A")];

  it("aggregates by a user-defined field and lists a cell's items", () => {
    render(
      <WorkItemInsights
        results={results}
        viewId="v1"
        organizationId="o"
        extraColumns={["Custom.BugRank"]}
        onExtraColumnsChange={() => undefined}
      />,
    );
    // Heatmap defaults to rows = the custom field, columns = State.
    const cell = screen.getByRole("button", { name: "A, Active, 2 items" });
    fireEvent.click(cell);
    expect(screen.getByText("#1")).toBeTruthy();
    expect(screen.getByText("#3")).toBeTruthy();
    expect(screen.queryByText("#2")).toBeNull();
  });

  it("closes the item list with Escape and returns focus to the cell", () => {
    render(
      <WorkItemInsights
        results={results}
        viewId="v1"
        organizationId="o"
        extraColumns={["Custom.BugRank"]}
        onExtraColumnsChange={() => undefined}
      />,
    );
    const cell = screen.getByRole("button", { name: "A, Active, 2 items" });
    cell.focus();
    fireEvent.click(cell);
    fireEvent.keyDown(screen.getByLabelText("Work item insights"), { key: "Escape" });
    expect(screen.queryByLabelText("Matching items")).toBeNull();
    expect(document.activeElement).toBe(cell);
  });

  it("shows an empty message when the view has no items", () => {
    render(
      <WorkItemInsights results={[]} viewId="v1" organizationId="o" extraColumns={[]} onExtraColumnsChange={() => undefined} />,
    );
    expect(screen.getByText(/No work items/)).toBeTruthy();
  });
});
