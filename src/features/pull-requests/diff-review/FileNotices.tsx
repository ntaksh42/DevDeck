import type { ReactNode } from "react";
import { commandErrorMessage, type PrChangedFile, type PrFileDiff, type PrThread, type PullRequestChanges, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { ErrorState, LoadingState } from "@/components/StateDisplay";
import { isLineEndingOnlyChange, type DiffStats } from "./diffModel";
import { isMarkdown, MarkdownDiffView } from "./MarkdownDiffView";
import { UnavailableNotice } from "./PrDiffChrome";
import { isImageFilePath, PrDiffImageView } from "./PrDiffImageView";

/** What the open file shows instead of its lines: loading, an error, an image or rendered Markdown. Null for code. */
export function insteadOfLines(input: {
  pr: ReviewPullRequestSummary;
  changes: PullRequestChanges | undefined;
  file: PrChangedFile | null;
  diff: PrFileDiff | undefined;
  computing: boolean;
  error: unknown;
  fileUrl: string | null;
  rendered: boolean;
  split: boolean;
}): ReactNode {
  const { pr, changes, file, diff, fileUrl } = input;
  if (input.error) return <ErrorState message={commandErrorMessage(input.error)} />;
  if (!changes) return <LoadingState />;
  if (!file) return <p className="p-4 text-sm text-muted-foreground">No changed files.</p>;
  if (!diff || input.computing) return <LoadingState />;
  const unavailable = diff.targetUnavailableReason ?? diff.baseUnavailableReason;
  if (unavailable === "binary" && isImageFilePath(file.path)) return <PrDiffImageView pr={pr} file={file} changes={changes} fileUrl={fileUrl} />;
  if (unavailable) return <UnavailableNotice reason={unavailable} url={fileUrl} />;
  if (input.rendered && isMarkdown(file.path)) return <MarkdownDiffView before={diff.baseContent} after={diff.targetContent} split={input.split} />;
  return null;
}

/** Above a file's lines: what kind of change it is and the comments without a line. */
export function FileNotices({
  file,
  diff,
  stats,
  composer,
  unplaced,
  renderThread,
}: {
  file: PrChangedFile | null;
  diff: PrFileDiff | undefined;
  stats: DiffStats;
  /** The box for a comment on the whole file, while it is open. */
  composer: ReactNode;
  unplaced: PrThread[];
  renderThread: (thread: PrThread) => ReactNode;
}) {
  return (
    <>
      {file?.originalPath && stats.added === 0 && stats.removed === 0 ? (
        <p className="border-b border-border bg-info/10 px-3 py-1 text-xs text-info">Renamed without content changes.</p>
      ) : null}
      {diff && isLineEndingOnlyChange(diff.baseContent, diff.targetContent) ? (
        <p className="border-b border-border bg-warning/10 px-3 py-1 text-xs text-warning">Only line endings changed in this file.</p>
      ) : null}
      {composer ? <div className="border-b border-border p-3"><div className="max-w-3xl">{composer}</div></div> : null}
      {unplaced.length > 0 ? (
        <div className="space-y-1.5 border-b border-border p-3">
          <p className="text-xs text-muted-foreground">Comments on the file or on lines not in this diff</p>
          {unplaced.map((thread) => <div key={thread.id} className="max-w-3xl">{renderThread(thread)}</div>)}
        </div>
      ) : null}
    </>
  );
}

/** A push arrived while reading; the version on screen stays until the reader asks for the new one. */
export function NewPushNotice({ onShow }: { onShow: () => void }) {
  return (
    <p role="status" className="flex items-center gap-2 border-b border-info/30 bg-info/10 px-3 py-1 text-sm">
      New changes were pushed. You are still reading the earlier version.
      <button type="button" onClick={onShow} className="h-6 rounded border border-input bg-field px-2 text-xs font-medium hover:bg-accent">
        Show new changes (U)
      </button>
    </p>
  );
}
