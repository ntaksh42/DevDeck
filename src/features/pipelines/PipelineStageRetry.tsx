import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { commandErrorMessage, retryPipelineStage } from "@/lib/azdoCommands";
import { PipelineConfirmBar } from "./PipelineConfirmBar";
import { type TreeNode } from "./pipelineTimelineTree";

type RetryTarget = { identifier: string; name: string };

/** A stage of a finished run that failed or was canceled and can be retried in place. */
export function isRetryableStage(node: TreeNode): boolean {
  const result = (node.result ?? "").toLowerCase();
  return (
    node.nodeType?.toLowerCase() === "stage" &&
    !!node.identifier &&
    (result === "failed" || result === "canceled")
  );
}

/**
 * Re-runs one failed stage of a finished run instead of queueing a whole new
 * run. The Timeline row asks (button or `T`), an inline bar confirms with
 * "Retry failed jobs" or "Retry all jobs", and focus goes back to the row.
 * The owner is keyed by run, so a pending confirmation never carries over.
 */
export function useStageRetry({
  organizationId,
  projectId,
  buildId,
}: {
  organizationId: string;
  projectId: string;
  buildId: number | null;
}) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<RetryTarget | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const mutation = useMutation({
    mutationFn: ({ target, all }: { target: RetryTarget; all: boolean }) =>
      retryPipelineStage({
        organizationId,
        projectId,
        buildId: buildId as number,
        stageIdentifier: target.identifier,
        forceRetryAllJobs: all,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["pipelineRun", organizationId, projectId, buildId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["pipelineSubscriptionHistory", organizationId, projectId],
      });
    },
  });

  function ask(node: TreeNode, from: HTMLElement | null) {
    if (buildId == null || mutation.isPending || !isRetryableStage(node)) return;
    returnFocus.current = from;
    setPending({ identifier: node.identifier as string, name: node.name ?? (node.identifier as string) });
  }

  function close() {
    setPending(null);
    const target = returnFocus.current;
    window.setTimeout(() => (target?.isConnected ? target : null)?.focus(), 0);
  }

  function confirm(all: boolean) {
    const target = pending;
    close();
    if (target) mutation.mutate({ target, all });
  }

  return {
    pending,
    ask,
    close,
    confirm,
    disabled: mutation.isPending,
    busyIdentifier: mutation.isPending ? (mutation.variables?.target.identifier ?? null) : null,
    error: mutation.isError ? mutation.error : null,
  };
}

export type StageRetry = ReturnType<typeof useStageRetry>;

/** The confirmation bar and the last error, shown right under the Timeline. */
export function PipelineStageRetryConfirm({ retry }: { retry: StageRetry }) {
  return (
    <>
      {retry.pending ? (
        <PipelineConfirmBar
          message={`Retry stage ${retry.pending.name} in this run?`}
          confirmLabel="Retry failed jobs"
          cancelLabel="Cancel"
          extra={{ label: "Retry all jobs", onSelect: () => retry.confirm(true) }}
          onConfirm={() => retry.confirm(false)}
          onCancel={retry.close}
        />
      ) : null}
      {retry.error ? (
        <p role="alert" className="flex items-center gap-1 px-3 py-1 text-xs text-destructive">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          {commandErrorMessage(retry.error)}
        </p>
      ) : null}
    </>
  );
}
