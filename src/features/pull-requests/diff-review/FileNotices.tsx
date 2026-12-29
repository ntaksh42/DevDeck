import { useMemo, type ReactNode } from "react";
import { commandErrorMessage, type PrChangedFile, type PrFileDiff, type PrThread, type PullRequestChanges, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { ErrorState, LoadingState } from "@/components/StateDisplay";
import { isLineEndingOnlyChange, type DiffLine, type DiffStats } from "./diffModel";
import { MarkdownFileDiff } from "./MarkdownFileDiff";
import { isMarkdown, type MarkdownAnnotation, type MarkdownRange } from "./MarkdownDiffView";
import { lineCommentSide, threadSide, type LineThreads } from "./threadPlacement";
import type { ComposerTarget } from "./PrDiffLineComposer";
import { UnavailableNotice } from "./PrDiffChrome";
import { isImageFilePath, PrDiffImageView } from "./PrDiffImageView";
import { isSvgFilePath, svgContentToDataUrl } from "./svgImageUrl";

export function getSvgDataUrls(file: PrChangedFile | null, diff: PrFileDiff | undefined, svgAsImage?: boolean) {
  if (!svgAsImage || !file || !diff || !isSvgFilePath(file.path)) return null;
  if (diff.targetUnavailableReason ?? diff.baseUnavailableReason) return null;
  const baseDataUrl = svgContentToDataUrl(diff.baseContent);
  const targetDataUrl = svgContentToDataUrl(diff.targetContent);
  return baseDataUrl || targetDataUrl ? { baseDataUrl, targetDataUrl } : null;
}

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
  svgAsImage?: boolean;
  svgDataUrls?: ReturnType<typeof getSvgDataUrls>;
  /** Not the file the keys act on. */
  passive?: boolean;
  split: boolean;
  stats: DiffStats;
  markdown: {
    lines: DiffLine[];
    cursor: number | null;
    placed: { byLine: LineThreads; unplaced: PrThread[] };
    renderThread: (thread: PrThread) => ReactNode;
    target: ComposerTarget | null;
    composer: ReactNode;
    onOpen: (target: Extract<ComposerTarget, { kind: "lines" }>, trigger: HTMLButtonElement) => void;
  };
}): ReactNode {
  const { pr, changes, file, diff, fileUrl } = input;
  if (input.error) return <ErrorState message={commandErrorMessage(input.error)} />;
  if (!changes) return <LoadingState />;
  if (!file) return <p className="p-4 text-sm text-muted-foreground">No changed files.</p>;
  if (!diff || input.computing) return <LoadingState />;
  const unavailable = diff.targetUnavailableReason ?? diff.baseUnavailableReason;
  if (unavailable === "binary" && isImageFilePath(file.path)) return <PrDiffImageView pr={pr} file={file} changes={changes} fileUrl={fileUrl} passive={input.passive} />;
  if (unavailable) return <UnavailableNotice reason={unavailable} url={fileUrl} passive={input.passive} />;
  const dataUrls = input.svgDataUrls === undefined ? getSvgDataUrls(file, diff, input.svgAsImage) : input.svgDataUrls;
  if (dataUrls) {
    const { placed, renderThread, target, composer } = input.markdown;
    return (
      <>
        <FileNotices file={file} diff={diff} stats={input.stats} composer={target?.kind === "file" ? composer : null} unplaced={placed.unplaced} renderThread={renderThread} />
        <PrDiffImageView pr={pr} file={file} changes={changes} fileUrl={fileUrl} dataUrls={dataUrls} />
      </>
    );
  }
  if (input.rendered && isMarkdown(file.path)) {
    const { lines, placed, renderThread, target, composer, onOpen } = input.markdown;
    const annotations: MarkdownAnnotation[] = [];
    for (const thread of [...placed.byLine.values()].flat()) {
      const side = threadSide(thread);
      const first = side === "left" ? thread.leftLine : thread.rightLine;
      const last = (side === "left" ? thread.leftLineEnd : thread.rightLineEnd) ?? first;
      if (first == null || last == null) continue;
      annotations.push({ id: String(thread.id), side, first: Math.min(first, last), last: Math.max(first, last), content: renderThread(thread) });
    }
    if (target?.kind === "lines") {
      const selected = lines.slice(Math.min(target.startIndex, target.endIndex), Math.max(target.startIndex, target.endIndex) + 1);
      const side = lineCommentSide(selected, target.side ?? "right");
      const numbers = selected.map((line) => lineOnSide(line, side)).filter((number): number is number => number != null);
      const first = numbers[0];
      const last = numbers[numbers.length - 1];
      if (first != null && last != null) annotations.push({ id: "composer", side, first, last, content: composer });
    }
    function onComment({ side, first, last }: MarkdownRange, trigger: HTMLButtonElement) {
      const startIndex = lines.findIndex((line) => lineOnSide(line, side) === first);
      const endIndex = lines.findIndex((line) => lineOnSide(line, side) === last);
      if (startIndex >= 0 && endIndex >= 0) onOpen({ kind: "lines", startIndex, endIndex, side }, trigger);
    }
    const at = input.markdown.cursor == null ? undefined : lines[input.markdown.cursor];
    const side = at?.targetLine != null ? "right" : "left";
    const line = lineOnSide(at, side);
    return (
      <>
        <FileNotices file={file} diff={diff} stats={input.stats} composer={target?.kind === "file" ? composer : null} unplaced={placed.unplaced} renderThread={renderThread} />
        <MarkdownFileDiff key={`${file.path}:${changes.baseCommitId}:${changes.targetCommitId}`} pr={pr} file={file} changes={changes} before={diff.baseContent} after={diff.targetContent} split={input.split} review={{ annotations, onComment }}
          cursor={line == null ? null : { side, line, index: input.markdown.cursor! }} />
      </>
    );
  }
  return null;
}

function lineOnSide(line: DiffLine | undefined, side: MarkdownRange["side"]) {
  return side === "left" ? line?.baseLine : line?.targetLine;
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
  // Reads both versions in full: not again for every key pressed in the review.
  const onlyLineEndings = useMemo(() => !!diff && isLineEndingOnlyChange(diff.baseContent, diff.targetContent), [diff]);
  const unchanged = stats.added === 0 && stats.removed === 0;
  return (
    <>
      {file?.originalPath && diff && diff.baseContent === diff.targetContent ? (
        <p className="border-b border-border bg-info/10 px-3 py-1 text-xs text-info">Renamed without content changes.</p>
      ) : null}
      {onlyLineEndings ? (
        <p className="border-b border-border bg-warning/10 px-3 py-1 text-xs text-warning">Only line endings changed in this file.</p>
      ) : diff && !diff.baseContent && !diff.targetContent && diff.baseContent !== diff.targetContent ? (
        <p className="border-b border-border bg-info/10 px-3 py-1 text-xs text-info">This file is empty.</p>
      ) : diff && unchanged && diff.baseContent !== diff.targetContent ? (
        <p className="border-b border-border bg-warning/10 px-3 py-1 text-xs text-warning">Only whitespace changed in this file. The Whitespace setting (W) hides it.</p>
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
        Show new changes
      </button>
    </p>
  );
}
