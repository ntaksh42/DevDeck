import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppSettings } from "@/lib/azdoCommands";
import {
  pipelineSubscriptionHistoryQueryKey,
  savePipelineSubscriptions,
} from "./pipelineSubscriptionsStorage";
import { detectPipelineTransition, usePipelineInvestigation } from "./usePipelineInvestigation";

const mocks = vi.hoisted(() => ({
  listPipelineRuns: vi.fn(),
  startPipelineInvestigation: vi.fn().mockResolvedValue(undefined),
  reportWatchedPipelines: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/lib/azdoCommands", () => mocks);
vi.mock("./pipelineAutoInvestigate", () => ({
  isInvestigableFailure: (event: string, run: {result: string}) => event === "finished" && run.result === "failed",
  startPipelineInvestigation: mocks.startPipelineInvestigation,
}));

describe("detectPipelineTransition", () => {
  it("never detects on the first observation", () => {
    expect(detectPipelineTransition(undefined, { buildId: 1, inProgress: true })).toBeNull();
    expect(detectPipelineTransition(undefined, { buildId: 1, inProgress: false })).toBeNull();
  });

  it("detects started when the same run flips to running", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: false }, { buildId: 1, inProgress: true }),
    ).toBe("started");
  });

  it("detects finished when the same run completes", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: true }, { buildId: 1, inProgress: false }),
    ).toBe("finished");
  });

  it("does not repeat while the run keeps the same state", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: true }, { buildId: 1, inProgress: true }),
    ).toBeNull();
    expect(
      detectPipelineTransition(
        { buildId: 1, inProgress: false },
        { buildId: 1, inProgress: false },
      ),
    ).toBeNull();
  });

  it("detects started when a newer run is already running", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: false }, { buildId: 2, inProgress: true }),
    ).toBe("started");
  });

  it("stays quiet when the latest run was deleted and an older one is latest again", () => {
    expect(
      detectPipelineTransition({ buildId: 5, inProgress: false }, { buildId: 4, inProgress: false }),
    ).toBeNull();
  });

  it("detects finished when a newer run already completed between polls", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: true }, { buildId: 2, inProgress: false }),
    ).toBe("finished");
  });
});

describe("usePipelineInvestigation", () => {
  afterEach(() => {
    window.localStorage.removeItem("azdodeck:pipelineSubscriptions");
    vi.clearAllMocks();
  });

  it("starts a fresh baseline when a pipeline is watched again", async () => {
    const sub = {
      organizationId: "org",
      projectId: "project",
      definitionId: 10,
      projectName: "Project",
      definitionName: "CI",
    };
    const key = pipelineSubscriptionHistoryQueryKey(sub.organizationId, sub.projectId, sub.definitionId);
    const firstRun = { buildId: 1, status: "completed", result: "succeeded" };
    const unwatchedRun = { buildId: 2, status: "inProgress", result: null };
    const client = new QueryClient();
    savePipelineSubscriptions([sub]);
    client.setQueryData(key, [firstRun]);
    mocks.listPipelineRuns.mockResolvedValue([firstRun]);

    renderHook(
      () => usePipelineInvestigation({ autoAgentPipelinesEnabled: true } as AppSettings),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
    await waitFor(() => expect(mocks.listPipelineRuns).toHaveBeenCalledTimes(1));

    act(() => savePipelineSubscriptions([]));
    client.setQueryData(key, [unwatchedRun]);
    mocks.listPipelineRuns.mockResolvedValue([unwatchedRun]);
    act(() => savePipelineSubscriptions([sub]));
    await waitFor(() => expect(mocks.listPipelineRuns).toHaveBeenCalledTimes(2));
    expect(mocks.startPipelineInvestigation).not.toHaveBeenCalled();

    act(() => {
      client.setQueryData(key, [{ ...unwatchedRun, status: "completed", result: "failed" }]);
    });
    await waitFor(() => expect(mocks.startPipelineInvestigation).toHaveBeenCalledWith(
      expect.objectContaining({ result: "failed" }),
    ));
  });

  function renderWatch(client: QueryClient) {
    return renderHook(
      () => usePipelineInvestigation({ autoAgentPipelinesEnabled: true } as AppSettings),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
  }
  const watched = {
    organizationId: "org",
    projectId: "project",
    definitionId: 11,
    projectName: "Project",
    definitionName: "CI",
  };

  it("tells the Inbox about a failed run with auto-investigation off", async () => {
    const client = new QueryClient();
    savePipelineSubscriptions([watched]);
    const run = { buildId: 7, buildNumber: "7", status: "completed", result: "failed", sourceBranch: "refs/heads/main" };
    mocks.listPipelineRuns.mockResolvedValue([run]);
    renderHook(
      () => usePipelineInvestigation({ autoAgentPipelinesEnabled: false } as AppSettings),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
    await waitFor(() => expect(mocks.reportWatchedPipelines).toHaveBeenLastCalledWith([
      expect.objectContaining({ definitionId: 11, failedRun: expect.objectContaining({ buildId: 7 }) }),
    ]));
    expect(mocks.startPipelineInvestigation).not.toHaveBeenCalled();
  });

  it("investigates the first run of a pipeline that had none when it was watched", async () => {
    const client = new QueryClient();
    savePipelineSubscriptions([watched]);
    mocks.listPipelineRuns.mockResolvedValue([]);
    renderWatch(client);
    const key = pipelineSubscriptionHistoryQueryKey("org", "project", 11);
    await waitFor(() => expect(client.getQueryData(key)).toEqual([]));

    act(() => {
      client.setQueryData(key, [{ buildId: 1, status: "completed", result: "failed" }]);
    });

    await waitFor(() => expect(mocks.startPipelineInvestigation).toHaveBeenCalledWith(
      expect.objectContaining({ result: "failed" }),
    ));
  });

  it("follows the branch a pipeline is watched on, and does not take a change of branch for a new run", async () => {
    savePipelineSubscriptions([watched]);
    mocks.listPipelineRuns.mockImplementation(async ({ branch }: { branch?: string }) =>
      branch === "main" ? [{ buildId: 9, status: "completed", result: "failed" }] : [{ buildId: 5, status: "completed", result: "succeeded" }]);
    const client = new QueryClient();
    renderWatch(client);
    const key = pipelineSubscriptionHistoryQueryKey("org", "project", 11);
    await waitFor(() => expect(client.getQueryData(key)).toBeTruthy());

    mocks.startPipelineInvestigation.mockClear();
    act(() => savePipelineSubscriptions([{ ...watched, branch: "main" }]));
    const mainKey = [...key, "branch", "main"];
    await waitFor(() => expect(client.getQueryData(mainKey)).toBeTruthy());
    expect(mocks.startPipelineInvestigation).not.toHaveBeenCalled();

    act(() => client.setQueryData(mainKey, [{ buildId: 10, status: "completed", result: "failed" }]));
    await waitFor(() => expect(mocks.startPipelineInvestigation).toHaveBeenCalledTimes(1));

    // Back to every branch: a run that failed meanwhile is newer than the cached ones, but not news.
    mocks.listPipelineRuns.mockResolvedValue([{ buildId: 12, status: "completed", result: "failed" }]);
    act(() => savePipelineSubscriptions([watched]));
    await waitFor(() => expect(client.getQueryData(key)).toMatchObject([{ buildId: 12 }]));
    await act(async () => {});
    expect(mocks.startPipelineInvestigation).toHaveBeenCalledTimes(1);
  });

  it("keeps polling while the window is hidden", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    try {
      savePipelineSubscriptions([watched]);
      mocks.listPipelineRuns.mockResolvedValue([{ buildId: 1, status: "inProgress", result: null }]);
      const { unmount } = renderWatch(new QueryClient());
      await act(() => vi.advanceTimersByTimeAsync(100));
      mocks.listPipelineRuns.mockResolvedValue([{ buildId: 1, status: "completed", result: "failed" }]);
      await act(() => vi.advanceTimersByTimeAsync(61_000));
      expect(mocks.startPipelineInvestigation).toHaveBeenCalledWith(
        expect.objectContaining({ result: "failed" }),
      );
      unmount();
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });
});
