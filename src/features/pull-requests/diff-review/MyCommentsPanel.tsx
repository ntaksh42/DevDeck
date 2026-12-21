import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PrIteration, PrThread, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { MarkdownView } from "@/lib/markdown";
import { buildDiffLines, type DiffLine } from "./diffModel";
import { DiffSnippet } from "./DiffSnippet";
import { fileAtCommitQuery } from "./fileDiffQuery";
import { PlaceLabel, ReviewSidePanel } from "./ReviewSidePanel";

const CONTEXT = 6;
type FileThread = PrThread & { filePath: string };

/** The threads I started on a line or a file, unresolved ones first. */
export function myThreads(threads: PrThread[]): FileThread[] {
  return threads
    .filter((thread): thread is FileThread => !!thread.filePath && !!thread.comments.find((comment) => !comment.isSystem)?.isMine)
    .sort((a, b) => Number(a.isResolved) - Number(b.isResolved));
}

/** The commented line then, with what became of it and the lines around it. */
export function changesAround(then: string, now: string, line: number): { lines: DiffLine[]; at: DiffLine; changed: boolean } | null {
  const lines = buildDiffLines(then, now);
  const index = lines.findIndex((candidate) => candidate.baseLine === line);
  if (index < 0) return null;
  // The line's replacement may sit below a whole block of removed ones.
  let end = index;
  while (end + 1 < lines.length && lines[end + 1].kind !== "context" && lines[index].kind !== "context") end += 1;
  const shown = lines.slice(Math.max(0, index - CONTEXT), end + CONTEXT + 1);
  return { lines: shown, at: lines[index], changed: lines[index].kind === "del" };
}

function ThenAndNow({
  pr,
  thread,
  iterations,
  latest,
}: {
  pr: ReviewPullRequestSummary;
  thread: FileThread;
  iterations: PrIteration[];
  latest: PullRequestChanges | undefined;
}) {
  const { origin } = thread;
  const onRight = origin?.rightLine != null;
  const line = origin?.rightLine ?? origin?.leftLine ?? null;
  const iteration = iterations.find((candidate) => candidate.id === origin?.iterationId);
  const thenCommit = (onRight ? iteration?.targetCommitId : iteration?.baseCommitId) ?? null;
  const nowCommit = latest?.targetCommitId ?? null;
  const thenPath = origin?.filePath ?? thread.filePath;
  const known = line != null && !!thenCommit && !!nowCommit;
  const then = useQuery({ ...fileAtCommitQuery(pr, thenCommit ?? "", thenPath), enabled: known });
  const now = useQuery({ ...fileAtCommitQuery(pr, nowCommit ?? "", thread.filePath), enabled: known });
  const around = useMemo(() => {
    if (then.data?.targetContent == null || now.data?.targetContent == null || line == null) return null;
    return changesAround(then.data.targetContent, now.data.targetContent, line);
  }, [then.data, now.data, line]);

  const note = (text: string) => <p className="px-2.5 py-2 text-muted-foreground">{text}</p>;
  if (origin?.rightLine == null && origin?.leftLine == null && thread.rightLine == null && thread.leftLine == null) {
    return note("This comment is on the whole file.");
  }
  if (!known) return note("Position unknown: the version you commented on was not recorded.");
  if (then.isError || now.isError) return note("The two versions could not be read.");
  if (then.isLoading || now.isLoading) return note("Comparing…");
  if (now.data?.targetUnavailableReason === "missing") return note("The file is no longer in the pull request.");
  if (!around) return note("Position unknown: the line was not found in the version you commented on.");
  return (
    <>
      <p className="flex items-center gap-2 border-b border-border/60 px-2.5 py-1.5">
        <span className={`rounded px-1.5 py-px font-medium ${around.changed ? "bg-info/10 text-info" : "bg-warning/15 text-warning"}`}>
          {around.changed ? "Changed since your comment" : "Line unchanged since your comment"}
        </span>
        <span className="text-muted-foreground">Update {origin?.iterationId} → latest</span>
      </p>
      <DiffSnippet lines={around.lines} highlight={around.at} label="The commented code then and now" />
    </>
  );
}

/** My comments one after another, each with the code as I saw it and as it is now (M). */
export function MyCommentsPanel({
  pr,
  threads,
  iterations,
  latest,
  onOpen,
  onToggleResolved,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  threads: PrThread[];
  iterations: PrIteration[];
  latest: PullRequestChanges | undefined;
  onOpen: (thread: PrThread) => void;
  onToggleResolved: (thread: PrThread) => void;
  onClose: () => void;
}) {
  const mine = useMemo(() => myThreads(threads), [threads]);
  return (
    <ReviewSidePanel
      title="My comments"
      items={mine}
      keyOf={(thread) => String(thread.id)}
      emptyText="You have no comments on the files of this pull request."
      hint="↑ ↓ select · Enter go to line · R resolve / reactivate · Esc close"
      onOpen={onOpen}
      onClose={onClose}
      onKey={(key, thread) => {
        if (key !== "r") return false;
        onToggleResolved(thread);
        return true;
      }}
      renderRow={(thread) => (
        <>
          <span className="flex min-w-0 items-center gap-2">
            <PlaceLabel path={thread.filePath} line={thread.rightLine ?? thread.leftLine} />
            <span className={`ml-auto shrink-0 ${thread.isResolved ? "text-muted-foreground" : "font-medium text-warning"}`}>
              {thread.isResolved ? "Resolved" : "Active"}
            </span>
          </span>
          <span className="block truncate text-muted-foreground">{thread.comments.find((comment) => !comment.isSystem)?.content}</span>
        </>
      )}
      renderDetail={(thread) => (
        <>
          <div className="space-y-1 border-b border-border/60 px-2.5 py-2">
            {thread.comments.filter((comment) => !comment.isSystem).map((comment) => (
              <div key={comment.id}>
                <span className="font-medium">{comment.author ?? "Unknown"}</span>
                <MarkdownView text={comment.content ?? ""} baseUrl={pr.webUrl} />
              </div>
            ))}
            <button type="button" onClick={() => onToggleResolved(thread)} className="h-7 rounded-md border border-input bg-field px-2 hover:bg-accent">
              {thread.isResolved ? "Reactivate" : "Resolve"}
            </button>
          </div>
          <ThenAndNow pr={pr} thread={thread} iterations={iterations} latest={latest} />
        </>
      )}
    />
  );
}
