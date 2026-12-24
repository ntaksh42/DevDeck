import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { syncUpdatedEventSchema, triggerSync, type SyncScope } from "@/lib/azdoCommands";
import { subscribeTauriEvent } from "@/lib/tauriEvents";
import { invalidateSyncedDataQueries, invalidationScopesForSyncScope } from "./appHelpers";
import { HOT_SYNC_FOCUS_MIN_INTERVAL_MS } from "./types";
import type { View } from "./types";

export function currentViewSyncScope(activeView: View): SyncScope {
  if (
    activeView === "workItems" ||
    activeView === "myWorkItems" ||
    activeView === "workItemViews"
  ) {
    return "myWorkItems";
  }
  // These views show pull requests and work items together (the Inbox's work
  // item mentions come from the work item sync), so refresh both.
  if (
    activeView === "settings" ||
    activeView === "inbox" ||
    activeView === "notifications" ||
    activeView === "crossOrgSummary"
  ) {
    return "all";
  }
  return "myReviews";
}

export function useSyncManager(organizationsLength: number, activeView: View) {
  const queryClient = useQueryClient();
  const startupHotSyncStartedRef = useRef(false);
  const lastHotSyncRequestedAtRef = useRef(0);

  const isPendingRef = useRef(false);

  // What `sync:updated` already refreshed since the running sync was requested.
  // Refreshing it again when the sync ends would send every open preview's and
  // view's requests to Azure DevOps twice.
  const refreshedRef = useRef(new Set<SyncScope>());

  const syncMutation = useMutation({
    mutationFn: (input: { scope?: SyncScope; force?: boolean }) => {
      refreshedRef.current.clear();
      return triggerSync(input);
    },
    onSuccess: (_data, input) => {
      const scopes = invalidationScopesForSyncScope(input.scope).filter((scope) => !refreshedRef.current.has(scope));
      // Requests already on their way are not started over.
      invalidateSyncedDataQueries(queryClient, scopes, { cancelRefetch: false });
      void queryClient.invalidateQueries({ queryKey: ["syncStates"] });
    },
  });
  isPendingRef.current = syncMutation.isPending;

  function refreshCurrentView(): void {
    if (activeView === "pipelines") {
      // Pipelines are fetched live, not via background sync: refetch every
      // pipeline query (board history, run detail, log, approvals, ...).
      void queryClient.invalidateQueries({
        predicate: (query) => typeof query.queryKey[0] === "string" && query.queryKey[0].startsWith("pipeline"),
      });
      return;
    }
    if (organizationsLength > 0 && !syncMutation.isPending) {
      syncMutation.mutate({ scope: currentViewSyncScope(activeView), force: true });
    }
  }

  function requestHotSync(reason: "startup" | "focus"): void {
    if (organizationsLength === 0 || isPendingRef.current) return;
    if (reason === "focus") {
      const elapsed = Date.now() - lastHotSyncRequestedAtRef.current;
      if (elapsed < HOT_SYNC_FOCUS_MIN_INTERVAL_MS) return;
    }
    lastHotSyncRequestedAtRef.current = Date.now();
    syncMutation.mutate({ scope: "hot" });
  }

  useEffect(() => {
    if (startupHotSyncStartedRef.current || organizationsLength === 0) return;
    startupHotSyncStartedRef.current = true;
    requestHotSync("startup");
  }, [organizationsLength]);

  useEffect(() => {
    function refetchStaleActive() {
      // Background syncs while hidden mark queries stale with refetchType: "none".
      // Global refetchOnWindowFocus is disabled, so explicitly refetch stale active
      // queries whenever the window returns to the foreground.
      // Restoring the window fires both visibilitychange and focus; the second
      // one must not start the same requests over.
      void queryClient.refetchQueries({ type: "active", stale: true }, { cancelRefetch: false });
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        refetchStaleActive();
        requestHotSync("focus");
      }
    }
    function onWindowFocus() {
      refetchStaleActive();
      requestHotSync("focus");
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onWindowFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onWindowFocus);
    };
  }, [organizationsLength, queryClient]);

  useEffect(() => {
    return subscribeTauriEvent("sync:updated", (payload) => {
      const parsed = syncUpdatedEventSchema.safeParse(payload);
      const scopes = parsed.success ? parsed.data.scopes : ["all" as const];
      for (const scope of scopes.flatMap(invalidationScopesForSyncScope)) refreshedRef.current.add(scope);
      invalidateSyncedDataQueries(queryClient, scopes);
    });
  }, [queryClient]);

  return { syncMutation, refreshCurrentView, requestHotSync };
}
