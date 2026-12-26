import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppSettings } from "@/lib/azdoCommands";
import {
  pipelineSubscriptionHistoryQueryKey,
  savePipelineSubscriptions,
} from "./pipelineSubscriptionsStorage";
import { detectPipelineTransition, usePipelineWatchNotifications } from "./usePipelineWatchNotifications";

const mocks = vi.hoisted(() => ({
  listPipelineRuns: vi.fn(),
  reportWatchedPipelines: vi.fn().mockResolvedValue(0),
  recordNotification: vi.fn().mockResolvedValue(undefined),
  showPipelineWatchNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/azdoCommands", () => mocks);
vi.mock("@/lib/desktopNotifications", () => mocks);
vi.mock("./pipelineAutoInvestigate", () => ({
  isInvestigableFailure: vi.fn(),
  startPipelineInvestigation: vi.fn(),
}));

describe("detectPipelineTransition", () => {
  it("never notifies on the first observation", () => {
    expect(detectPipelineTransition(undefined, { buildId: 1, inProgress: true })).toBeNull();
    expect(detectPipelineTransition(undefined, { buildId: 1, inProgress: false })).toBeNull();
  });

  it("notifies started when the same run flips to running", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: false }, { buildId: 1, inProgress: true }),
    ).toBe("started");
  });

  it("notifies finished when the same run completes", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: true }, { buildId: 1, inProgress: false }),
    ).toBe("finished");
  });

  it("does not re-notify while the run keeps the same state", () => {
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

  it("notifies started when a newer run is already running", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: false }, { buildId: 2, inProgress: true }),
    ).toBe("started");
  });

  it("stays quiet when the latest run was deleted and an older one is latest again", () => {
    expect(
      detectPipelineTransition({ buildId: 5, inProgress: false }, { buildId: 4, inProgress: false }),
    ).toBeNull();
  });

  it("notifies finished when a newer run already completed between polls", () => {
    expect(
      detectPipelineTransition({ buildId: 1, inProgress: true }, { buildId: 2, inProgress: false }),
    ).toBe("finished");
  });
});

describe("usePipelineWatchNotifications", () => {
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
      () => usePipelineWatchNotifications({ desktopNotificationsEnabled: true } as AppSettings),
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
    expect(mocks.showPipelineWatchNotification).not.toHaveBeenCalled();
    expect(mocks.recordNotification).not.toHaveBeenCalled();

    act(() => {
      client.setQueryData(key, [{ ...unwatchedRun, status: "completed", result: "succeeded" }]);
    });
    await waitFor(() => expect(mocks.showPipelineWatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({ transition: "finished" }),
      expect.anything(),
    ));
  });

  function renderWatch(client: QueryClient) {
    return renderHook(
      () => usePipelineWatchNotifications({ desktopNotificationsEnabled: true } as AppSettings),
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

  it("tells the Inbox about a failed run with notifications off, without notifying", async () => {
    const client = new QueryClient();
    savePipelineSubscriptions([watched]);
    const run = { buildId: 7, buildNumber: "7", status: "completed", result: "failed", sourceBranch: "refs/heads/main" };
    mocks.listPipelineRuns.mockResolvedValue([run]);
    renderHook(
      () => usePipelineWatchNotifications({ desktopNotificationsEnabled: false } as AppSettings),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
    await waitFor(() => expect(mocks.reportWatchedPipelines).toHaveBeenLastCalledWith([
      expect.objectContaining({ definitionId: 11, failedRun: expect.objectContaining({ buildId: 7 }) }),
    ]));
    expect(mocks.showPipelineWatchNotification).not.toHaveBeenCalled();
  });

  it("notifies about the first run of a pipeline that had none when it was watched", async () => {
    const client = new QueryClient();
    savePipelineSubscriptions([watched]);
    mocks.listPipelineRuns.mockResolvedValue([]);
    renderWatch(client);
    const key = pipelineSubscriptionHistoryQueryKey("org", "project", 11);
    await waitFor(() => expect(client.getQueryData(key)).toEqual([]));

    act(() => {
      client.setQueryData(key, [{ buildId: 1, status: "inProgress", result: null }]);
    });

    await waitFor(() => expect(mocks.showPipelineWatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({ transition: "started" }),
      expect.anything(),
    ));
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
      expect(mocks.showPipelineWatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({ transition: "finished" }),
        expect.anything(),
      );
      unmount();
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });
});
