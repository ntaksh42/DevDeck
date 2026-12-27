import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PipelineRunDetail } from "@/lib/azdoCommands";
import { PipelineRunDetailPanel } from "./PipelineRunDetailPanel";

const mocks = vi.hoisted(() => ({
  getPipelineRun: vi.fn(),
  getPipelineRunLogTail: vi.fn(),
  listPipelineArtifacts: vi.fn(),
  listPipelineTestResults: vi.fn(),
}));

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  getAppSettings: async () => ({ readOnlyValidationModeEnabled: false }),
  ...mocks,
}));

function detail(buildId = 7): PipelineRunDetail {
  return {
    run: {
      organizationId: "contoso",
      projectId: "p1",
      projectName: "Project",
      buildId,
      buildNumber: `build-${buildId}`,
      definitionId: 1,
      definitionName: "CI",
      status: "inProgress",
      result: null,
      sourceBranch: "refs/heads/main",
      reason: "manual",
      requestedFor: "Demo User",
      queueTime: "2026-06-13T09:00:00Z",
      startTime: "2026-06-13T09:00:05Z",
      finishTime: null,
      webUrl: "https://dev.azure.com/contoso/p1/_build/results?buildId=7",
    },
    timelineUnavailable: false,
    timeline: [
      {
        id: "job", parentId: null, nodeType: "Job", name: "Compile", state: "inProgress", result: null,
        startTime: null, finishTime: null, logId: 3, errorCount: 0, warningCount: 0, order: 1,
      },
    ],
  };
}

let client: QueryClient;
function panel(buildId = 7) {
  return (
    <QueryClientProvider client={client}>
      <PipelineRunDetailPanel organizationId="contoso" projectId="p1" buildId={buildId} />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mocks.getPipelineRun.mockImplementation(async (input: { buildId: number }) => detail(input.buildId));
  mocks.getPipelineRunLogTail.mockResolvedValue({ lines: ["compiling"], firstLine: 1, truncated: false });
  mocks.listPipelineArtifacts.mockResolvedValue([]);
  mocks.listPipelineTestResults.mockResolvedValue({
    total: 0, passed: 0, failed: 0, other: 0, failedTests: [], truncated: false,
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PipelineRunDetailPanel refresh", () => {
  it("keeps the run and its log on screen when a poll fails", async () => {
    render(panel());
    fireEvent.click(await screen.findByRole("treeitem", { name: /Compile/ }));
    await screen.findByText("compiling");
    fireEvent.click(screen.getByRole("button", { name: /Search/ }));
    fireEvent.change(await screen.findByLabelText("Search log"), { target: { value: "comp" } });

    mocks.getPipelineRun.mockRejectedValue(new Error("Service unavailable"));
    mocks.getPipelineRunLogTail.mockRejectedValue(new Error("Service unavailable"));
    await act(async () => {
      await client.refetchQueries({ queryKey: ["pipelineRun"] });
      await client.refetchQueries({ queryKey: ["pipelineRunLog"] });
    });

    expect((await screen.findAllByText("Service unavailable")).length).toBeGreaterThan(0);
    expect(screen.getByRole("treeitem", { name: /Compile/ })).toBeTruthy();
    expect((screen.getByLabelText("Search log") as HTMLInputElement).value).toBe("comp");
  });

  it("only loads the runs the user stops on while moving fast", async () => {
    const { rerender } = render(panel(1));
    for (let buildId = 2; buildId <= 20; buildId += 1) rerender(panel(buildId));

    await screen.findByText("build-20");
    const loaded = mocks.getPipelineRun.mock.calls.map(([input]) => input.buildId);
    expect(loaded).toEqual([1, 20]);
    await waitFor(() => expect(mocks.listPipelineArtifacts).toHaveBeenCalledTimes(2));
  });
});
