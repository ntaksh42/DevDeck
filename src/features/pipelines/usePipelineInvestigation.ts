import { useEffect, useRef, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import type { AppSettings } from "@/lib/azdoCommands";
import { isInProgressStatus } from "./pipelineStatus";
import { isInvestigableFailure, startPipelineInvestigation } from "./pipelineAutoInvestigate";
import { useWatchedPipelineInbox } from "./watchedPipelineInbox";
import {
  latestRunsQuery,
  loadPipelineSubscriptions,
  PIPELINE_SUBSCRIPTIONS_CHANGED_EVENT,
  type PipelineSubscription,
  subscriptionKey,
} from "./pipelineSubscriptionsStorage";

// Background poll cadence for watched pipelines. Faster than the board's idle
// 60s so a start/finish is noticed reasonably promptly, but slow enough that
// watching many pipelines does not flood the API.
const WATCH_POLL_INTERVAL_MS = 30_000;
const HIDDEN_WATCH_POLL_INTERVAL_MS = 60_000;
/** With automatic investigation off only the Inbox reads the runs, and it can wait. */
const INBOX_POLL_INTERVAL_MS = 5 * 60_000;
/** Baseline of a pipeline without runs: any run is newer than it. */
const NO_RUN: WatchedRunState = { buildId: 0, inProgress: false };

/** A pipeline watched on another branch is followed afresh: its runs are not newer or older than the previous branch's. */
function watchKey(sub: PipelineSubscription): string {
  return `${subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId)} ${sub.branch ?? ""}`;
}

export type WatchedRunState = { buildId: number; inProgress: boolean };

// Compares the latest run we have already reacted to (`prev`) with the latest
// run we just observed (`next`) for one subscription. Returns the transition
// or null when there is nothing new. The first observation has no
// `prev`, so it only establishes a baseline without starting an investigation.
export function detectPipelineTransition(
  prev: WatchedRunState | undefined,
  next: WatchedRunState,
): "started" | "finished" | null {
  if (!prev) return null;
  if (next.buildId === prev.buildId) {
    if (prev.inProgress && !next.inProgress) return "finished";
    if (!prev.inProgress && next.inProgress) return "started";
    return null;
  }
  // The latest run was deleted and an older one took its place.
  if (next.buildId < prev.buildId) return null;
  // A newer run is now the latest one. If it is still running the pipeline just
  // kicked off; if it is already done the run completed between two polls and we
  // missed the start, which is still worth a "finished" transition.
  return next.inProgress ? "started" : "finished";
}

export function usePipelineInvestigation(settings: AppSettings | null): void {
  const enabled =
    !!settings?.autoAgentPipelinesEnabled && !settings?.readOnlyValidationModeEnabled;
  const [subscriptions, setSubscriptions] = useState<PipelineSubscription[]>(() =>
    loadPipelineSubscriptions(),
  );
  const lastSeenRef = useRef<Map<string, WatchedRunState>>(new Map());

  useEffect(() => {
    const reload = () => {
      const next = loadPipelineSubscriptions();
      const watchedKeys = new Set(next.map((sub) =>
        watchKey(sub),
      ));
      for (const key of lastSeenRef.current.keys()) {
        if (!watchedKeys.has(key)) lastSeenRef.current.delete(key);
      }
      setSubscriptions(next);
    };
    window.addEventListener(PIPELINE_SUBSCRIPTIONS_CHANGED_EVENT, reload);
    window.addEventListener("storage", reload);
    return () => {
      window.removeEventListener(PIPELINE_SUBSCRIPTIONS_CHANGED_EVENT, reload);
      window.removeEventListener("storage", reload);
    };
  }, []);

  const queries = useQueries({
    queries: subscriptions.map((sub) => ({
      ...latestRunsQuery(sub),
      enabled: settings !== null,
      refetchOnMount: "always" as const,
      refetchInterval: () =>
        !enabled ? INBOX_POLL_INTERVAL_MS :
        document.visibilityState === "hidden" ? HIDDEN_WATCH_POLL_INTERVAL_MS : WATCH_POLL_INTERVAL_MS,
      refetchIntervalInBackground: true,
    })),
  });

  // Runs cached before a pipeline was watched this way (its branch was changed
  // back) are out of date: what they miss would look like it had just happened.
  const observedRuns = queries.map((query) => (query.isFetchedAfterMount ? query.data : undefined));
  useWatchedPipelineInbox(subscriptions, observedRuns, settings !== null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Re-run detection only when a latest run actually changes, not on every poll
  // that returns identical data.
  const fingerprint = subscriptions
    .map((sub, index) => {
      const key = watchKey(sub);
      const runs = observedRuns[index];
      const latest = runs?.[0];
      if (!latest) return `${key}:${runs ? "empty" : "none"}`;
      return `${key}:${latest.buildId}:${isInProgressStatus(latest.status) ? 1 : 0}`;
    })
    .join("|");

  useEffect(() => {
    if (!enabled) {
      // Drop baselines so re-enabling investigations does not replay transitions
      // that happened while they were off.
      lastSeenRef.current.clear();
      return;
    }
    const settingsValue = settingsRef.current;
    if (!settingsValue) return;
    subscriptions.forEach((sub, index) => {
      const runs = observedRuns[index];
      if (!runs) return;
      const key = watchKey(sub);
      const latest = runs[0];
      if (!latest) {
        if (!lastSeenRef.current.has(key)) lastSeenRef.current.set(key, NO_RUN);
        return;
      }
      const next: WatchedRunState = {
        buildId: latest.buildId,
        inProgress: isInProgressStatus(latest.status),
      };
      const transition = detectPipelineTransition(lastSeenRef.current.get(key), next);
      lastSeenRef.current.set(key, next);
      if (!transition) return;
      if (
        settingsValue.autoAgentPipelinesEnabled &&
        !settingsValue.readOnlyValidationModeEnabled &&
        isInvestigableFailure(transition, latest)
      ) {
        void startPipelineInvestigation(latest)
          .catch((error) => console.error("Failed to submit pipeline investigation", error));
      }
    });
    // `subscriptions`/`observedRuns` are read fresh each render and are consistent
    // with `fingerprint`, so depending on the fingerprint is sufficient.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fingerprint, enabled]);
}
