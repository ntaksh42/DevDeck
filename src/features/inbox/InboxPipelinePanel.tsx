import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { commandErrorMessage, getPipelineRunLogTail, type PipelineRunDetail } from "@/lib/azdoCommands";
import { logLineSeverity } from "@/features/pipelines/pipelineLogSeverity";
import { ancestorIdsOfLog, buildTimelineTree, findFirstFailure } from "@/features/pipelines/pipelineTimelineTree";
import { ACTION_BUTTON, Kbd, ReplyArea } from "./InboxPreviewPanels";
import type { InboxEntry } from "./inboxPresentation";

const MAX_LINES = 20;

/** The log without the timestamp Azure DevOps starts every line with. */
function readable(line: string): string {
  return line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, "").replace(/^##\[(error|warning)\]/, "");
}

/** What the log says went wrong: its error lines, or its end when none is marked as one. */
export function failureLines(lines: string[]): { lines: string[]; errors: boolean } {
  const errors = lines.filter((line) => logLineSeverity(line) === "error");
  return { lines: (errors.length > 0 ? errors : lines).slice(-MAX_LINES).map(readable), errors: errors.length > 0 };
}

/** A failed run: timeline summary, all failed steps, the first failure's log, then on to the run itself. */
export function InboxPipelinePanel({ item, run, loading, error, onOpen }: {
  item: InboxEntry;
  run: PipelineRunDetail | null;
  loading: boolean;
  error: ReactNode;
  onOpen: () => void;
}) {
  const summary = useMemo(() => {
    const timeline = run?.timeline ?? [];
    if (timeline.length === 0) return null;
    const leaves = timeline.filter((node) => node.nodeType === "Task");
    const records = leaves.length > 0 ? leaves : timeline;
    const failed = records.filter((node) => node.result?.toLowerCase() === "failed");
    const succeeded = records.filter((node) => node.result?.toLowerCase() === "succeeded").length;
    const skipped = records.filter((node) => node.result?.toLowerCase() === "skipped").length;
    return {
      total: records.length,
      succeeded,
      failedCount: failed.length,
      skipped,
      failedNames: failed.map((node) => node.name).slice(0, 6),
    };
  }, [run]);

  const step = useMemo(() => {
    const tree = buildTimelineTree(run?.timeline ?? []);
    const failure = findFirstFailure(tree);
    if (!run || failure?.logId == null) return null;
    const above = ancestorIdsOfLog(tree, failure.logId).map((id) => run.timeline.find((node) => node.id === id)?.name);
    return { logId: failure.logId, path: [...above, failure.name].filter(Boolean).join(" › ") };
  }, [run]);
  const logQuery = useQuery({
    queryKey: ["pipelineRunLog", item.organizationId, item.projectId, item.commentId, step?.logId ?? null],
    queryFn: () =>
      getPipelineRunLogTail({
        organizationId: item.organizationId,
        projectId: item.projectId,
        buildId: item.commentId,
        logId: step?.logId as number,
      }),
    enabled: step !== null,
    staleTime: 60_000,
  });
  const shown = logQuery.data ? failureLines(logQuery.data.lines) : null;

  return (
    <>
      <div className="flex items-center gap-2 px-3 py-2 text-sm">
        <span className="min-w-0 flex-1 break-words">
          {loading ? "Loading the run…" : step ? <>Failed at <span className="font-semibold">{step.path}</span></> : run ? "The run failed without a failed step." : null}
        </span>
        <button type="button" className={ACTION_BUTTON} onClick={onOpen}>
          Open run <Kbd>Shift+Enter</Kbd>
        </button>
      </div>
      {summary ? (
        <div aria-label="Pipeline step summary" className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/30 px-3 py-1.5 text-2xs">
          <span className="font-semibold text-success">{summary.succeeded} succeeded</span>
          {summary.failedCount > 0 ? (
            <span className="font-semibold text-destructive">{summary.failedCount} failed</span>
          ) : null}
          {summary.skipped > 0 ? (
            <span className="text-muted-foreground">{summary.skipped} skipped</span>
          ) : null}
          {summary.failedNames.length > 1 ? (
            <span className="min-w-0 truncate text-muted-foreground" title={summary.failedNames.join(", ")}>
              Failed: {summary.failedNames.join(" · ")}
            </span>
          ) : null}
        </div>
      ) : null}
      {step ? (
        <section aria-label="Failed step log">
          <p className="bg-muted/40 px-3 py-1 text-2xs text-muted-foreground">
            {logQuery.isError
              ? `Could not load the log: ${commandErrorMessage(logQuery.error)}`
              : !shown ? "Loading the log…" : shown.errors ? "Errors in the log" : shown.lines.length > 0 ? "End of the log" : "The log is empty."}
          </p>
          {shown && shown.lines.length > 0 ? (
            <pre className={`whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs ${shown.errors ? "text-destructive" : "text-foreground"}`}>
              {shown.lines.join("\n")}
            </pre>
          ) : null}
        </section>
      ) : null}
      <ReplyArea error={error} />
    </>
  );
}
