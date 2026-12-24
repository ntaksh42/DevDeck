import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { TimelineNode } from "@/lib/azdoCommands";
import { buildTimelineTree, type TreeNode } from "./pipelineTimelineTree";

const retryPipelineStage = vi.fn();
vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  retryPipelineStage: (...args: unknown[]) => retryPipelineStage(...args),
}));

import { isRetryableStage, PipelineStageRetryConfirm, useStageRetry } from "./PipelineStageRetry";
import { PipelineTimeline } from "./PipelineTimeline";

function node(overrides: Partial<TimelineNode>): TimelineNode {
  return {
    id: "n",
    parentId: null,
    nodeType: "Stage",
    name: "Stage",
    identifier: null,
    state: "completed",
    result: "succeeded",
    startTime: null,
    finishTime: null,
    logId: null,
    errorCount: 0,
    warningCount: 0,
    order: 1,
    ...overrides,
  };
}

// The run detail panel's wiring: the Timeline asks, the bar under it confirms.
function Harness({ tree }: { tree: TreeNode[] }) {
  const retry = useStageRetry({ organizationId: "contoso", projectId: "p1", buildId: 7 });
  return (
    <>
      <PipelineTimeline
        tree={tree}
        expanded={new Set()}
        onToggle={() => {}}
        selectedLogId={null}
        onSelectLog={() => {}}
        retry={{
          isRetryable: isRetryableStage,
          onRetry: retry.ask,
          disabled: retry.disabled,
          busyIdentifier: retry.busyIdentifier,
        }}
      />
      <PipelineStageRetryConfirm retry={retry} />
    </>
  );
}

function renderTimeline(nodes: TimelineNode[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness tree={buildTimelineTree(nodes)} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  retryPipelineStage.mockReset();
  retryPipelineStage.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("stage retry in the Timeline", () => {
  it("offers Retry only on failed or canceled stages that have an identifier", () => {
    renderTimeline([
      node({ id: "s1", name: "Build", identifier: "Build" }),
      node({ id: "s2", name: "Deploy", identifier: "Deploy", result: "failed", order: 2 }),
      node({ id: "s3", name: "Smoke", identifier: "Smoke", result: "canceled", order: 3 }),
      node({ id: "s4", name: "Legacy", result: "failed", order: 4 }),
    ]);
    expect(screen.getAllByRole("button", { name: /^Retry stage/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      "Retry stage Deploy",
      "Retry stage Smoke",
    ]);
  });

  it("retries only the failed jobs after confirmation and returns focus to the row", async () => {
    renderTimeline([node({ id: "s", name: "Deploy", identifier: "Deploy_Prod", result: "failed" })]);
    const row = screen.getByRole("treeitem", { name: /Deploy/ });

    fireEvent.click(screen.getByRole("button", { name: "Retry stage Deploy" }));
    // Nothing is sent until the inline confirmation is accepted, and focus starts on the safe choice.
    expect(retryPipelineStage).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog").getAttribute("aria-label")).toBe("Retry stage Deploy in this run?");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Retry failed jobs" }));
    await vi.waitFor(() =>
      expect(retryPipelineStage).toHaveBeenCalledWith({
        organizationId: "contoso",
        projectId: "p1",
        buildId: 7,
        stageIdentifier: "Deploy_Prod",
        forceRetryAllJobs: false,
      }),
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(row));
  });

  it("refreshes the watched pipelines' run history, which showed the run as failed", async () => {
    const client = new QueryClient();
    const history = ["pipelineSubscriptionHistory", "contoso", "p1", 1];
    client.setQueryData(history, []);
    render(
      <QueryClientProvider client={client}>
        <Harness tree={buildTimelineTree([node({ id: "s", name: "Deploy", identifier: "Deploy", result: "failed" })])} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry stage Deploy" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry failed jobs" }));
    await waitFor(() => expect(client.getQueryState(history)?.isInvalidated).toBe(true));
  });

  it("opens the confirmation with T on the focused stage row and can retry every job", async () => {
    renderTimeline([node({ id: "s", name: "Deploy", identifier: "Deploy", result: "failed" })]);
    const row = screen.getByRole("treeitem", { name: /Deploy/ });
    row.focus();
    fireEvent.keyDown(row, { key: "t" });

    fireEvent.click(screen.getByRole("button", { name: "Retry all jobs" }));
    await vi.waitFor(() =>
      expect(retryPipelineStage).toHaveBeenCalledWith(
        expect.objectContaining({ stageIdentifier: "Deploy", forceRetryAllJobs: true }),
      ),
    );
  });

  it("Escape closes the confirmation without sending and returns focus to the row", async () => {
    renderTimeline([node({ id: "s", name: "Deploy", identifier: "Deploy", result: "failed" })]);
    const row = screen.getByRole("treeitem", { name: /Deploy/ });
    row.focus();
    fireEvent.keyDown(row, { key: "t" });
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(retryPipelineStage).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement).toBe(row));
  });

  it("T does nothing on a stage that succeeded", () => {
    renderTimeline([node({ id: "s", name: "Build", identifier: "Build" })]);
    const row = screen.getByRole("treeitem", { name: /Build/ });
    fireEvent.keyDown(row, { key: "t" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
