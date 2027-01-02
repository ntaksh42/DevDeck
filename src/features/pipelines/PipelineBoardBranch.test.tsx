import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { demoPipelineRuns } from "@/lib/demo/pipelines";
import { loadPipelineSubscriptions, savePipelineSubscriptions } from "./pipelineSubscriptionsStorage";
import { PipelinesView } from "./PipelinesView";

const mocks = vi.hoisted(() => ({ listPipelineRuns: vi.fn(), getPipelineRunProgress: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  ...mocks,
}));

const [mainRun, , running] = demoPipelineRuns();
// The feature branch passed after main had failed.
const feature = { ...mainRun, buildId: 12, buildNumber: "f12", sourceBranch: "refs/heads/feature/x" };
const main = { ...mainRun, buildId: 11, buildNumber: "m11", result: "failed" };
const ci = {
  organizationId: "contoso",
  projectId: "demo-project",
  projectName: "Demo Project",
  definitionId: 1,
  definitionName: "CI",
};

beforeEach(() => {
  mocks.getPipelineRunProgress.mockReset().mockResolvedValue(null);
  mocks.listPipelineRuns
    .mockReset()
    .mockImplementation(async ({ branch }: { branch?: string }) =>
      [feature, main].filter((run) => !branch || run.sourceBranch === `refs/heads/${branch}`),
    );
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

async function openBoard() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PipelinesView />
    </QueryClientProvider>,
  );
  return screen.findByRole("button", { name: /^CI/, expanded: true }, { timeout: 8000 });
}
const row = () => document.querySelector("[data-board-summary]")?.textContent;

describe("the branch that decides a pipeline's state", () => {
  it("is chosen with B, kept with the watch, and every branch comes back with All branches", async () => {
    savePipelineSubscriptions([ci]);
    const header = await openBoard();
    await waitFor(() => expect(row()).toContain("Succeeded"));

    act(() => header.focus());
    fireEvent.keyDown(header, { key: "b" });
    const form = await screen.findByRole("dialog", { name: "Branch for CI" });
    const input = within(form).getByLabelText<HTMLInputElement>("Branch");
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "refs/heads/main" } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

    await waitFor(() => expect(row()).toContain("Failed"));
    expect(loadPipelineSubscriptions()).toEqual([{ ...ci, branch: "main" }]);
    expect(document.activeElement).toBe(header);

    fireEvent.keyDown(header, { key: "b" });
    fireEvent.click(await screen.findByRole("button", { name: "All branches" }));
    await waitFor(() => expect(row()).toContain("Succeeded"));
    expect(loadPipelineSubscriptions()).toEqual([ci]);
  }, 15000);

  it("keeps the focus on the row when its new state moves it", async () => {
    savePipelineSubscriptions([ci, { ...ci, definitionId: 2, definitionName: "Nightly" }]);
    mocks.listPipelineRuns.mockImplementation(async ({ definitionId, branch }: { definitionId: number; branch?: string }) =>
      definitionId === 2 ? [main] : branch ? [feature] : [running]);
    const header = await openBoard();
    const names = () => [...document.querySelectorAll("[data-board-row]")].map((el) => el.textContent?.match(/CI|Nightly/)?.[0]);
    await waitFor(() => expect(names()).toEqual(["CI", "Nightly"]));
    await waitFor(() => expect(row()).toContain("Running"));
    act(() => header.focus());
    fireEvent.keyDown(header, { key: "b" });
    const input = within(await screen.findByRole("dialog", { name: "Branch for CI" })).getByLabelText("Branch");
    fireEvent.change(input, { target: { value: "feature/x" } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(names()).toEqual(["Nightly", "CI"]));
    const ciSummary = () => document.querySelector('[data-board-row$=" 1"] [data-board-summary]')?.textContent;
    await waitFor(() => expect(ciSummary()).toContain("Succeeded"));
    expect((document.activeElement as HTMLElement).dataset.boardHeader).toBe("contoso demo-project 1");
  }, 15000);

  it("does not change on Escape, which returns to the row", async () => {
    savePipelineSubscriptions([{ ...ci, branch: "main" }]);
    const header = await openBoard();
    act(() => header.focus());
    fireEvent.keyDown(header, { key: "b" });
    const input = within(await screen.findByRole("dialog", { name: "Branch for CI" })).getByLabelText("Branch");
    fireEvent.change(input, { target: { value: "other" } });
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(header));
    expect(loadPipelineSubscriptions()).toEqual([{ ...ci, branch: "main" }]);
  }, 15000);

  it("still lists the runs of every branch under the pipeline", async () => {
    savePipelineSubscriptions([{ ...ci, branch: "main" }]);
    await openBoard();
    const grid = await screen.findByRole("grid", { name: "CI runs" });
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(1));
    const showAll = screen.getByRole("button", { name: "Show all branches" });
    act(() => showAll.focus());
    fireEvent.click(showAll);
    expect((document.activeElement as HTMLElement).dataset.boardHeader).toBe("contoso demo-project 1");
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(2));
    expect(row()).toContain("Failed");
  }, 15000);
});

describe("the stage of a running pipeline", () => {
  it("is shown on its row, and only asked for while it runs", async () => {
    savePipelineSubscriptions([ci]);
    mocks.listPipelineRuns.mockResolvedValue([running]);
    mocks.getPipelineRunProgress.mockResolvedValue({ stage: "Deploy", position: 2, total: 3, waiting: true });
    await openBoard();
    expect(await screen.findByText("Waiting: Deploy")).toBeTruthy();
    expect(screen.getByText("2/3")).toBeTruthy();
    cleanup();

    mocks.getPipelineRunProgress.mockClear();
    mocks.listPipelineRuns.mockResolvedValue([main]);
    await openBoard();
    await waitFor(() => expect(row()).toContain("Failed"));
    expect(mocks.getPipelineRunProgress).not.toHaveBeenCalled();
  }, 15000);

  it("leaves the row as running when the stage cannot be read", async () => {
    savePipelineSubscriptions([ci]);
    mocks.listPipelineRuns.mockResolvedValue([running]);
    mocks.getPipelineRunProgress.mockRejectedValue(new Error("offline"));
    await openBoard();
    await waitFor(() => expect(mocks.getPipelineRunProgress).toHaveBeenCalled());
    expect(row()).toContain("Running");
    expect(row()).not.toContain("Error");
  }, 15000);
});
