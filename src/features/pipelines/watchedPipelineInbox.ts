import { useEffect } from "react";
import { reportWatchedPipelines, type PipelineRunSummary, type WatchedPipelineReport } from "@/lib/azdoCommands";
import { shortBranch } from "./pipelineStatus";
import type { PipelineSubscription } from "./pipelineSubscriptionsStorage";

/** A pipeline that has been failing for longer is not news when it is first seen. */
const MAX_FAILURE_AGE_MS = 7 * 24 * 60 * 60_000;

/**
 * What the Inbox is told about a watched pipeline: whether its newest run with
 * an outcome failed. Running and canceled runs say nothing, so the one before
 * them counts. `runs` is newest first, unset while they have not loaded.
 */
export function watchedPipelineReport(
  sub: PipelineSubscription,
  runs: PipelineRunSummary[] | undefined,
  now: number,
): WatchedPipelineReport {
  const outcomeOf = (run: PipelineRunSummary) => run.result?.toLowerCase();
  const newest = runs?.find((run) => ["succeeded", "partiallysucceeded", "failed"].includes(outcomeOf(run) ?? ""));
  const failed = !!newest && outcomeOf(newest) === "failed";
  const finishedAt = Date.parse(newest?.finishTime ?? newest?.queueTime ?? "");
  const recent = !(now - finishedAt > MAX_FAILURE_AGE_MS);
  return {
    organizationId: sub.organizationId,
    projectId: sub.projectId,
    projectName: sub.projectName,
    definitionId: sub.definitionId,
    definitionName: sub.definitionName,
    branch: sub.branch ?? null,
    passed: !!newest && !failed,
    failedRun:
      newest && failed && recent
        ? {
            buildId: newest.buildId,
            summary: [
              newest.sourceBranch ? shortBranch(newest.sourceBranch) : null,
              `#${newest.buildNumber ?? newest.buildId}`,
            ].filter(Boolean).join(" · "),
            requestedFor: newest.requestedFor,
            webUrl: newest.webUrl,
          }
        : null,
  };
}

/** Keeps the Inbox in line with the watched pipelines: sent once on start, then whenever an outcome or the list changes. */
export function useWatchedPipelineInbox(
  subscriptions: PipelineSubscription[],
  runs: (PipelineRunSummary[] | undefined)[],
  enabled: boolean,
): void {
  const report = JSON.stringify(
    subscriptions.map((sub, index) => watchedPipelineReport(sub, runs[index], Date.now())),
  );
  useEffect(() => {
    if (!enabled) return;
    reportWatchedPipelines(JSON.parse(report) as WatchedPipelineReport[]).catch((error) =>
      console.error("Failed to update the Inbox with watched pipelines", error),
    );
  }, [report, enabled]);
}
