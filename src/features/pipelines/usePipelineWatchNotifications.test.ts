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
  recordNotification: vi.fn().mockResolvedValue(undefined),
  saveHomePipelines: vi.fn().mockResolvedValue(undefined),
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
});
