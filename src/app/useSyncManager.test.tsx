import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { useSyncManager, currentViewSyncScope } from "./useSyncManager";

const triggerSync = vi.hoisted(() => vi.fn());
const listeners = vi.hoisted(() => new Map<string, (payload: unknown) => void>());
vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  triggerSync,
}));
vi.mock("@/lib/tauriEvents", () => ({
  subscribeTauriEvent: (event: string, handler: (payload: unknown) => void) => {
    listeners.set(event, handler);
    return () => listeners.delete(event);
  },
}));

/** An open PR preview: an active query whose request takes a while. */
function openPreview(client: QueryClient) {
  const queryFn = vi.fn(() => new Promise((resolve) => setTimeout(() => resolve({}), 20)));
  client.setQueryData(["prReview", "org", "repo", 1], {}, { updatedAt: 1 });
  const observer = new QueryObserver(client, {
    queryKey: ["prReview", "org", "repo", 1], queryFn, staleTime: 30_000, refetchOnMount: false,
  });
  return { queryFn, unsubscribe: observer.subscribe(() => {}) };
}

describe("currentViewSyncScope", () => {
  it("refreshes the data the view shows", () => {
    expect(currentViewSyncScope("myReviews")).toBe("myReviews");
    expect(currentViewSyncScope("myWorkItems")).toBe("myWorkItems");
    expect(currentViewSyncScope("inbox")).toBe("all");
    expect(currentViewSyncScope("crossOrgSummary")).toBe("all");
  });
});

describe("useSyncManager", () => {
  it("refreshes the live pipeline queries on the Pipelines view", () => {
    const client = new QueryClient();
    client.setQueryData(["pipelineSubscriptionHistory", "org"], []);
    client.setQueryData(["pipelineRun", "org", 1], {});
    client.setQueryData(["myReviews", "org"], []);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSyncManager(0, "pipelines"), { wrapper });

    act(() => result.current.refreshCurrentView());

    expect(client.getQueryState(["pipelineSubscriptionHistory", "org"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["pipelineRun", "org", 1])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["myReviews", "org"])?.isInvalidated).toBe(false);
  });

  it("refetches an open preview once per manual sync, not once per announcement", async () => {
    const client = new QueryClient();
    const { queryFn, unsubscribe } = openPreview(client);
    triggerSync.mockImplementation(async () => {
      listeners.get("sync:updated")?.({ orgId: "*", scopes: ["all"] });
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSyncManager(0, "myReviews"), { wrapper });

    act(() => result.current.syncMutation.mutate({ scope: "all", force: true }));

    await waitFor(() => expect(result.current.syncMutation.isSuccess).toBe(true));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(queryFn).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("refetches stale data once when the restored window gets both events", async () => {
    const client = new QueryClient();
    const { queryFn, unsubscribe } = openPreview(client);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    renderHook(() => useSyncManager(0, "myReviews"), { wrapper });

    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(queryFn).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it.each([
    { announced: [["myReviews"], ["myWorkItems"], []] },
    { announced: [["myReviews"]] },
    { announced: [] },
  ])("reads each open preview once per sync ($announced)", async ({ announced }) => {
    const client = new QueryClient();
    client.setQueryData(["prReview", 1], {});
    client.setQueryData(["workItemPreview", 1], {});
    const invalidated: unknown[] = [];
    const invalidate = client.invalidateQueries.bind(client);
    client.invalidateQueries = (filters, options) => {
      invalidated.push(filters?.queryKey?.[0]);
      return invalidate(filters, options);
    };
    triggerSync.mockImplementation(async () => {
      for (const scopes of announced) listeners.get("sync:updated")?.({ orgId: "org", scopes });
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useSyncManager(1, "inbox"), { wrapper });
    await waitFor(() => expect(result.current.syncMutation.isSuccess).toBe(true));
    // The sync requested at startup, then one the user asks for.
    invalidated.length = 0;

    act(() => result.current.refreshCurrentView());
    await waitFor(() => expect(invalidated).toContain("syncStates"));
    await waitFor(() => expect(result.current.syncMutation.isSuccess).toBe(true));

    expect(invalidated.filter((key) => key === "prReview")).toHaveLength(1);
    expect(invalidated.filter((key) => key === "workItemPreview")).toHaveLength(1);
  });
});
