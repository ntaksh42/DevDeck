import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  listPullRequestChanges,
  type PrLocatorInput,
} from "@/lib/azdoCommands";
import { fileDiffQuery } from "./diff-review/fileDiffQuery";

/** Lines shown above and below the commented line. */
export const SNIPPET_CONTEXT_LINES = 5;
/** The same in a compact snippet, until it is expanded. */
const COMPACT_CONTEXT_LINES = 2;
/** The same in a standalone snippet. */
const STANDALONE_CONTEXT_LINES = 3;

/** The lines around `line` (1-based), clamped to the file. */
export function snippetLines(
  content: string,
  line: number,
  context = SNIPPET_CONTEXT_LINES,
): { number: number; text: string }[] {
  const lines = content.split(/\r?\n/);
  const first = Math.max(1, line - context);
  const last = Math.min(lines.length, line + context);
  const out: { number: number; text: string }[] = [];
  for (let number = first; number <= last; number += 1) {
    out.push({ number, text: lines[number - 1] ?? "" });
  }
  return out;
}

const UNAVAILABLE: Record<string, string> = {
  binary: "This is a binary file.",
  tooLarge: "The file is too large to show here.",
  missing: "The file is not in this version of the pull request.",
};

function unavailableMessage(reason: string | null): string {
  return (reason && UNAVAILABLE[reason]) || "The code is not available.";
}

export type PrCodeSnippetProps = {
  organizationId: string | null | undefined;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  filePath: string | null;
  /** 1-based line on the side named by `onNewSide`. */
  line: number | null;
  /** The new (target) side; false for a removed line on the old side. */
  onNewSide: boolean;
  /** Off when the owner already shows the path and line (thread cards). */
  showHeader?: boolean;
  /** Starts with fewer lines and a button for the rest. */
  compact?: boolean;
  /** Not directly above its comments: larger text, and no line leading down to them. */
  standalone?: boolean;
};

/**
 * The code a line comment points at, with the line marked. The file comes
 * from the PR's latest iteration (the new side; the old side for a removed
 * line). Failures stay inside this box and never block what is around it.
 */
export function PrCodeSnippet({
  organizationId,
  projectId,
  repositoryId,
  pullRequestId,
  filePath,
  line,
  onNewSide,
  showHeader = true,
  compact = false,
  standalone = false,
}: PrCodeSnippetProps) {
  const [expanded, setExpanded] = useState(false);
  const locator: PrLocatorInput = {
    organizationId: organizationId ?? undefined,
    projectId,
    repositoryId,
    pullRequestId,
  };
  const changesQuery = useQuery({
    // Shared with My Reviews' changed-files cache.
    queryKey: ["pullRequestChanges", organizationId, repositoryId, pullRequestId],
    queryFn: () => listPullRequestChanges(locator),
    enabled: !!filePath && line != null,
    staleTime: 5 * 60_000,
  });
  const changes = changesQuery.data;
  const diffQuery = useQuery({
    // Shared with the file review, whose files are then already read.
    ...fileDiffQuery(
      locator,
      changes,
      // A thread can sit on a file the latest iteration did not touch.
      changes?.files.find((candidate) => candidate.path === filePath) ??
        { path: filePath ?? "", originalPath: null, changeType: "edit", contentId: null, changeTrackingId: null },
    ),
    enabled: !!changes && !!filePath && line != null,
  });

  if (!filePath || line == null) return null;

  const header = (
    <div className="flex min-w-0 items-center gap-1 border-b border-border px-2 py-0.5 font-mono text-2xs text-muted-foreground">
      <span className="min-w-0 truncate" title={filePath}>
        {filePath}
      </span>
      <span className="shrink-0">:{line}</span>
      {!onNewSide ? <span className="shrink-0">(removed line)</span> : null}
    </div>
  );

  let body;
  const error = changesQuery.error ?? diffQuery.error;
  if (error) {
    body = <p className="px-2 py-1 text-2xs text-muted-foreground">Could not load the code: {commandErrorMessage(error)}</p>;
  } else if (!diffQuery.data) {
    body = <p className="px-2 py-1 text-2xs text-muted-foreground">Loading the code…</p>;
  } else {
    const diff = diffQuery.data;
    const content = onNewSide ? diff.targetContent : diff.baseContent;
    const reason = onNewSide ? diff.targetUnavailableReason : diff.baseUnavailableReason;
    const allLines = snippetLines(content ?? "", line, standalone ? STANDALONE_CONTEXT_LINES : undefined);
    const compactLines = snippetLines(content ?? "", line, COMPACT_CONTEXT_LINES);
    // A line past the end of the file (pushed over since) leaves no compact lines.
    const moreLines = compactLines.length > 0 ? allLines.length - compactLines.length : 0;
    const shownLines = compact && !expanded && moreLines > 0 ? compactLines : allLines;
    body = content == null ? (
      <p className="px-2 py-1 text-2xs text-muted-foreground">{unavailableMessage(reason)}</p>
    ) : (
      <>
      <div className="overflow-x-auto py-0.5">
        <table className={`w-full border-collapse font-mono ${standalone ? "text-xs leading-5" : "text-2xs leading-4"}`} aria-label={`Code around line ${line}`}>
          <tbody>
            {shownLines.map((row) => (
              <tr
                key={row.number}
                data-commented-line={row.number === line ? "true" : undefined}
                className={row.number === line ? "bg-warning/10" : undefined}
              >
                <td className="relative w-10 min-w-10 select-none pr-2 text-right align-top text-muted-foreground tabular-nums">
                  {!standalone && row.number >= line && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute -bottom-px left-1 w-1.5 border-l-2 border-primary/70 ${row.number === line ? "top-2 border-t-2" : "top-0"}`}
                    />
                  )}
                  {row.number}
                </td>
                <td className="whitespace-pre-wrap [overflow-wrap:anywhere] pr-2">{row.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {compact && moreLines > 0 ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="block w-full border-t border-border px-2 text-left text-2xs leading-4 text-link hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
        >
          {expanded ? "Show fewer lines" : `Show ${moreLines} more ${moreLines === 1 ? "line" : "lines"}`}
        </button>
      ) : null}
      </>
    );
  }

  return (
    <div data-pr-code="true" className="rounded border border-border bg-muted/40">
      {showHeader ? header : null}
      {body}
    </div>
  );
}
