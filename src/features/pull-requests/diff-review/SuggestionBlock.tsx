import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { applyPullRequestSuggestion, commandErrorMessage, prLocator, type PrThread, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { ConfirmDialog, useConfirm } from "@/components/ConfirmDialog";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";
import { buildDiffLines, type DiffLine } from "./diffModel";
import { DiffSnippet } from "./DiffSnippet";

/** The new file's lines a thread covers; null when they are not all on screen. */
export function suggestedRange(thread: PrThread, lines: DiffLine[]) {
  const start = thread.rightLine;
  if (start == null) return null;
  const end = Math.max(start, thread.rightLineEnd ?? start);
  const current = lines.filter((line) => line.targetLine != null && line.targetLine >= start && line.targetLine <= end);
  return current.length === end - start + 1 ? { start, end, text: current.map((line) => line.text).join("\n") } : null;
}

/**
 * A ```suggestion in a comment, shown as the change it makes. Applying commits
 * it to the source branch; `onLatest` is false while an older version is on
 * screen, whose lines must not be edited.
 */
export function SuggestionBlock({
  pr,
  thread,
  code,
  lines,
  onLatest,
  supported,
  onApplied,
}: {
  pr: ReviewPullRequestSummary;
  thread: PrThread;
  /** Null deletes the lines. */
  code: string | null;
  lines: DiffLine[];
  onLatest: boolean;
  /** False where the service cannot commit a suggestion (GitHub). */
  supported: boolean;
  onApplied: () => void;
}) {
  const client = useQueryClient();
  const { confirm, dialogProps } = useConfirm();
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const range = suggestedRange(thread, lines);
  const preview = useMemo(() => {
    const numbered = (line: number | null) => (line == null || !range ? null : line + range.start - 1);
    return buildDiffLines(range ? `${range.text}\n` : "", code == null ? "" : `${code}\n`).map((line) => ({
      ...line,
      baseLine: numbered(line.baseLine),
      targetLine: numbered(line.targetLine),
    }));
  }, [range?.start, range?.text, code]); // eslint-disable-line react-hooks/exhaustive-deps
  const applied = !!range && range.text === code;

  const filePath = thread.filePath;
  async function apply(filePath: string, range: NonNullable<ReturnType<typeof suggestedRange>>) {
    setApplying(true);
    setError(null);
    try {
      const commit = await applyPullRequestSuggestion({
        ...prLocator(pr),
        filePath,
        startLine: range.start,
        endLine: range.end,
        expected: range.text,
        replacement: code,
      });
      pushToast(`Suggestion committed as ${commit.slice(0, 8)}.`, undefined, NOTICE_TOAST_MS);
      onApplied();
      void client.invalidateQueries({ queryKey: ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId] });
    } catch (failure) {
      setError(commandErrorMessage(failure));
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="my-1 overflow-hidden rounded border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-2 py-1 text-2xs">
        <span className="font-semibold">Suggested change</span>
        <span className="flex-1" />
        {applied ? <span className="text-muted-foreground">Already in the file</span> : null}
        {supported && !onLatest && !applied ? <span className="text-muted-foreground">Open the latest changes to apply it</span> : null}
        {supported && filePath && range && onLatest && !applied ? (
          <button
            type="button"
            disabled={applying}
            onClick={() =>
              confirm({
                title: "Commit this suggestion?",
                message: `Adds a commit to the source branch that changes ${filePath} line ${range.start}${range.end > range.start ? `–${range.end}` : ""}, and resolves the comment. Those lines now read: ${range.text.trim().slice(0, 200) || "(blank)"}`,
                confirmLabel: "Commit",
                onConfirm: () => void apply(filePath, range),
              })
            }
            className="h-6 rounded border border-input bg-field px-2 font-medium hover:bg-accent disabled:opacity-50"
          >
            {applying ? "Committing…" : "Apply"}
          </button>
        ) : null}
      </div>
      <DiffSnippet lines={preview} label="Suggested change" />
      {error ? <p role="alert" className="border-t border-border px-2 py-1 text-destructive">{error}</p> : null}
      {dialogProps ? <ConfirmDialog {...dialogProps} /> : null}
    </div>
  );
}
