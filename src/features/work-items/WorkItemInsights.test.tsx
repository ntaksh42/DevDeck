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

  it("moves with arrow keys across empty heatmap cells and keeps one Tab stop", () => {
    const items = [
      { ...item(1, "Aki", "A"), state: "Active" },
      { ...item(2, "Aki", "A"), state: "Resolved" },
      { ...item(3, "Mori", "B"), state: "New" },
    ];
    render(
      <WorkItemInsights
        results={items}
        viewId="v1"
        organizationId="o"
        extraColumns={["Custom.BugRank"]}
        onExtraColumnsChange={() => undefined}
      />,
    );
    const first = screen.getByRole("button", { name: "A, Active, 1 items" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    // Columns are sorted: Active, New, Resolved; "A, New" is empty but focusable.
    expect(document.activeElement?.getAttribute("aria-label")).toBe("A, New, 0 items");
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("A, Resolved, 1 items");
    const stops = document.querySelectorAll('button[data-hm]:not([tabindex="-1"])');
    expect(stops).toHaveLength(1);
  });

  it("keeps a Tab stop when the heatmap shrinks below the last focused cell", () => {
    const items = [item(1, "Aki", "A"), item(2, "Aki", "B"), item(3, "Aki", "C")];
    const insights = (results: WorkItemSummary[]) => (
      <WorkItemInsights
        results={results}
        viewId="v1"
        organizationId="o"
        extraColumns={["Custom.BugRank"]}
        onExtraColumnsChange={() => undefined}
      />
    );
    const { rerender } = render(insights(items));
    screen.getByRole("button", { name: "C, Active, 1 items" }).focus();
    rerender(insights(items.slice(0, 1)));
    expect(document.querySelectorAll('button[data-hm][tabindex="0"]')).toHaveLength(1);
  });

  it("does not use the trend's date columns as default heatmap axes", () => {
    const dates = ["System.CreatedDate", "Microsoft.VSTS.Common.ResolvedDate", "Microsoft.VSTS.Common.ClosedDate"];
    render(
      <WorkItemInsights
        results={results}
        viewId="v-dates"
        organizationId="o"
        extraColumns={dates}
        onExtraColumnsChange={() => undefined}
      />,
    );
    expect((screen.getByLabelText("Rows") as HTMLSelectElement).value).toBe("b:workItemType");
    expect((screen.getByLabelText("Columns") as HTMLSelectElement).value).toBe("b:state");
  });

  it("lets global shortcuts bubble out of the layout", () => {
    const onKeyDown = vi.fn();
    render(
      <div onKeyDown={onKeyDown}>
        <WorkItemInsights
          results={results}
          viewId="v1"
          organizationId="o"
          extraColumns={["Custom.BugRank"]}
          onExtraColumnsChange={() => undefined}
        />
      </div>,
    );
    const cell = screen.getByRole("button", { name: "A, Active, 2 items" });
    fireEvent.keyDown(cell, { key: "k", ctrlKey: true });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    onKeyDown.mockClear();
    fireEvent.keyDown(cell, { key: "ArrowLeft" });
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});
