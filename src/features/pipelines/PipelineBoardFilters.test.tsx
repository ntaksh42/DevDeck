import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { demoPipelineRuns } from "@/lib/demo/pipelines";
import { PipelineSubscriptionsBoard } from "./PipelineSubscriptionsBoard";
import type { PipelineSubscription } from "./pipelineSubscriptionsStorage";

const listPipelineRuns = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  listPipelineRuns,
}));

const [succeeded, failed, running] = demoPipelineRuns();
const watch = (definitionId: number, definitionName: string): PipelineSubscription => ({
  organizationId: "contoso",
  projectId: "demo-project",
  projectName: "Demo Project",
  definitionId,
  definitionName,
});
const subscriptions = [watch(1, "CI"), watch(2, "Nightly")];

beforeEach(() => {
  listPipelineRuns.mockReset();
  listPipelineRuns.mockImplementation(async ({ definitionId, result }: { definitionId: number; result?: string }) =>
    (definitionId === 1 ? [succeeded, failed] : [running]).filter((run) => !result || run.result === result),
  );
});
afterEach(cleanup);

function renderBoard() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PipelineSubscriptionsBoard
        organizationId="contoso"
        subscriptions={subscriptions}
        selectedBuildId={null}
        filters={{ branch: "", result: "failed", requestedForMe: false }}
        onSelectRun={() => {}}
        onRemove={() => {}}
      />
    </QueryClientProvider>,
  );
}

describe("run filters on the board", () => {
  it("leave each pipeline's state and the counts on its newest run", async () => {
    renderBoard();
    await screen.findByText("1 match");
    const row = (key: string) => document.querySelector(`[data-board-row$=" ${key}"]`)?.textContent;
    expect(row("1")).toContain("Succeeded");
    expect(row("2")).toContain("Running");
    expect(row("2")).toContain("0 matches");
    expect(screen.getByRole("button", { name: /1 running/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /\d failed/ })).toBeNull();
  });

  it("choose the runs listed under a pipeline", async () => {
    renderBoard();
    await screen.findByText("1 match");
    fireEvent.click(screen.getByRole("button", { name: /^CI/, expanded: false }));
    const grid = await screen.findByRole("grid", { name: "CI runs" });
    await waitFor(() => expect(grid.querySelectorAll("[role='row']")).toHaveLength(1));
    expect(grid.textContent).toContain(failed.buildNumber);

    fireEvent.click(screen.getByRole("button", { name: /^Nightly/, expanded: false }));
    expect(await screen.findByText("No runs match the filter.")).toBeTruthy();
  });
});
