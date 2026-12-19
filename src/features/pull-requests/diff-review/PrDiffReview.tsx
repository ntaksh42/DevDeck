import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import {
  commandErrorMessage,
  prLocator,
  type PrChangedFile,
  type PrThread,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { ErrorState, LoadingState } from "@/components/StateDisplay";
import { usePrReviewActions } from "../usePrReviewActions";
import { CommentComposer } from "../CommentComposer";
import { buildDiffLines, buildSegments, changeStarts, diffStats, isLineEndingOnlyChange } from "./diffModel";
import { buildFileTree, changeLetter, orderedFiles } from "./fileTree";
import { isViewed, loadViewedMarks, saveViewedMarks, withViewed } from "./viewedStore";
import { usePrDiffData } from "./usePrDiffData";
import { PrDiffFileList } from "./PrDiffFileList";
import { PrDiffFileView, placeThreads } from "./PrDiffFileView";
import { usePrDiffThreadRenderer } from "./PrDiffThread";
import { nextThreadTarget, usePrDiffKeyboard } from "./usePrDiffKeyboard";
import { EMPTY_FILE_FILTER, filterFiles, isThreadShown, type FileFilter } from "./fileFilter";
import { CommentFilterSelect, PrDiffFilterBar } from "./PrDiffFilterBar";
import { PrDiffQuickOpen } from "./PrDiffQuickOpen";
import { PrDiffShortcutBar, PrDiffVoteSelect, ToggleButton, UnavailableNotice } from "./PrDiffChrome";

/** Azure DevOps' own view of one file in the PR. */
export function fileWebUrl(prWebUrl: string | null, path: string): string | null {
  if (!prWebUrl) return null;
  return `${prWebUrl}?_a=files&path=${encodeURIComponent(path)}`;
}

/**
 * Full-window review of a pull request's changed files: the file list on the
 * left, the selected file's diff on the right with its comment threads under
 * the lines they belong to. Opened with V from My Reviews or from the
 * preview's Changed files section; Esc returns to where it was opened.
 */
export function PrDiffReview({
  pr,
  initialPath,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  initialPath?: string;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const diffScrollRef = useRef<HTMLDivElement>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(initialPath ?? null);
  const [sinceOnly, setSinceOnly] = useState(false);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [fullFile, setFullFile] = useState(false);
  const [marks, setMarks] = useState(() => loadViewedMarks(pr));
  const [cursor, setCursor] = useState<number | null>(null);
  const [composerLine, setComposerLine] = useState<number | null>(null);
  const [expandedGaps, setExpandedGaps] = useState<ReadonlySet<number>>(new Set());
  const [fileFilter, setFileFilter] = useState<FileFilter>(EMPTY_FILE_FILTER);
  const [quickOpen, setQuickOpen] = useState(false);
  // Set by Shift+N / Shift+P when the next thread is in another file.
  const [pendingThread, setPendingThread] = useState<{ path: string; edge: "first" | "last" } | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);

  const actions = usePrReviewActions(pr);
  const { renderThread, mentionSearch, imageTarget } = usePrDiffThreadRenderer(pr, actions);

  // The file list comes first; the diff query needs to know which file is open.
  const [selectedFile, nextFile, allFiles, tree, listedCount] = useFileSelection(pr, selectedPath, sinceOnly, fileFilter);
  const { changesQuery, reviewQuery, diffQuery, sincePaths, hasPreviousReview } = usePrDiffData(
    pr,
    selectedFile,
    nextFile,
  );
  const changes = changesQuery.data;
  const targetCommit = changes?.targetCommitId ?? null;

  const diff = diffQuery.data;
  const lines = useMemo(
    () => (diff ? buildDiffLines(diff.baseContent, diff.targetContent, { ignoreWhitespace }) : []),
    [diff, ignoreWhitespace],
  );
  const threads = reviewQuery.data?.threads ?? [];
  const activeThreadCount = (path: string) =>
    threads.filter((thread) => thread.filePath === path && !thread.isResolved && thread.comments.some((c) => !c.isSystem)).length;
  const shownThread = (thread: PrThread) => isThreadShown(thread, fileFilter.comments);
  const fileThreads = useMemo(
    () => threads.filter((thread) => thread.filePath === selectedFile?.path && isThreadShown(thread, fileFilter.comments)),
    [threads, selectedFile?.path, fileFilter.comments],
  );
  const placed = useMemo(() => placeThreads(lines, fileThreads), [lines, fileThreads]);
  const segments = useMemo(() => {
    if (fullFile) return lines.length > 0 ? [{ kind: "rows" as const, rows: lines }] : [];
    const keep = new Set(placed.byLine.keys());
    if (composerLine != null) keep.add(composerLine);
    return buildSegments(lines, { keep });
  }, [lines, placed, composerLine, fullFile]);
  const starts = useMemo(() => changeStarts(lines), [lines]);
  const stats = diffStats(lines);

  // A new file opens at its first change, scrolled to the top.
  useEffect(() => {
    setExpandedGaps(new Set());
    setComposerLine(null);
    diffScrollRef.current?.scrollTo?.({ top: 0 });
  }, [selectedFile?.path, ignoreWhitespace]);
  useEffect(() => {
    setCursor(starts[0] ?? (lines.length > 0 ? 0 : null));
  }, [starts, lines.length]);
  useEffect(() => {
    if (!pendingThread || !diff || pendingThread.path !== selectedFile?.path) return;
    const threadLines = [...placed.byLine.keys()].sort((a, b) => a - b);
    const line = pendingThread.edge === "first" ? threadLines[0] : threadLines[threadLines.length - 1];
    if (line != null) setCursor(line);
    setPendingThread(null);
  }, [pendingThread, diff, placed, selectedFile?.path]);
  useEffect(() => {
    if (cursor == null) return;
    diffScrollRef.current
      ?.querySelector<HTMLElement>(`[data-diff-line="${cursor}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [cursor, expandedGaps]);
  useEffect(() => {
    rootRef.current?.focus();
  }, []);
  const files = orderedFiles(tree);
  useEffect(() => {
    if (!selectedPath && files.length > 0) setSelectedPath(files[0].path);
  }, [files, selectedPath]);

  const viewedCount = allFiles.filter((file) => isViewed(marks, file.path, targetCommit)).length;

  function toggleViewed(file: PrChangedFile) {
    const next = withViewed(marks, file.path, targetCommit, !isViewed(marks, file.path, targetCommit));
    setMarks(next);
    saveViewedMarks(pr, next);
  }

  function selectFile(file: PrChangedFile | undefined) {
    if (file) setSelectedPath(file.path);
  }

  function moveCursor(index: number) {
    if (index < 0 || index >= lines.length) return;
    const gap = segments.find((segment) => segment.kind === "gap" && segment.rows.includes(lines[index]));
    if (gap?.kind === "gap") setExpandedGaps((current) => new Set(current).add(gap.id));
    setCursor(index);
  }

  function moveThread(direction: 1 | -1) {
    const index = selectedFile ? files.findIndex((file) => file.path === selectedFile.path) : -1;
    const target = nextThreadTarget([...placed.byLine.keys()], cursor, direction, files, index, (file) =>
      threads.some(
        (thread) =>
          thread.filePath === file.path && (thread.rightLine != null || thread.leftLine != null) && shownThread(thread),
      ),
    );
    if (!target) return;
    if ("line" in target) moveCursor(target.line);
    else {
      setPendingThread({ path: target.file.path, edge: target.edge });
      setSelectedPath(target.file.path);
    }
  }

  function backToReview() {
    window.setTimeout(() => rootRef.current?.focus(), 0);
  }

  function closeComposer() {
    setComposerLine(null);
    window.setTimeout(() => rootRef.current?.focus(), 0);
  }

  const onKeyDown = usePrDiffKeyboard({
    files,
    selectedFile,
    isViewed: (file) => isViewed(marks, file.path, targetCommit),
    selectFile,
    toggleViewed,
    cursor,
    lineCount: lines.length,
    starts,
    moveCursor,
    openComposer: () => {
      if (cursor != null) setComposerLine(cursor);
    },
    openInBrowser: () => {
      const url = selectedFile ? fileWebUrl(pr.webUrl, selectedFile.path) : null;
      if (url) void openExternalUrl(url);
    },
    toggleWhitespace: () => setIgnoreWhitespace((value) => !value),
    toggleFullFile: () => setFullFile((value) => !value),
    moveThread,
    focusFilter: () => {
      filterInputRef.current?.focus();
      filterInputRef.current?.select();
    },
    openQuickOpen: () => setQuickOpen(true),
    close: onClose,
  });

  const composerTarget = composerLine != null ? lines[composerLine] : null;
  const composer = composerTarget ? (
    <div className="rounded-md border border-primary bg-card p-2 shadow-pane">
      <p className="mb-1 text-xs text-muted-foreground">
        New comment on line {composerTarget.targetLine ?? composerTarget.baseLine}
        {composerTarget.kind === "del" ? " (removed line)" : ""}
      </p>
      <CommentComposer
        autoFocus
        placeholder="Write a comment…"
        busy={actions.commentMutation.isPending}
        mentionSearch={mentionSearch}
        imageTarget={imageTarget}
        onCancel={closeComposer}
        onSubmit={(content) =>
          actions.commentMutation
            .mutateAsync({
              ...prLocator(pr),
              content,
              filePath: selectedFile?.path,
              ...(composerTarget.kind === "del"
                ? { leftLine: composerTarget.baseLine ?? undefined }
                : { rightLine: composerTarget.targetLine ?? undefined }),
            })
            .then(() => undefined)
        }
        onSubmitted={closeComposer}
      />
    </div>
  ) : null;

  const change = selectedFile ? changeLetter(selectedFile.changeType) : null;
  const unavailable = diff?.targetUnavailableReason ?? diff?.baseUnavailableReason ?? null;
  const fileUrl = selectedFile ? fileWebUrl(pr.webUrl, selectedFile.path) : null;

  let body;
  if (changesQuery.isError) body = <ErrorState message={commandErrorMessage(changesQuery.error)} />;
  else if (!changes) body = <LoadingState />;
  else if (!selectedFile) body = <p className="p-4 text-sm text-muted-foreground">No changed files.</p>;
  else if (diffQuery.isError) body = <ErrorState message={commandErrorMessage(diffQuery.error)} />;
  else if (!diff) body = <LoadingState />;
  else if (unavailable) body = <UnavailableNotice reason={unavailable} url={fileUrl} />;
  else {
    body = (
      <>
        {isLineEndingOnlyChange(diff.baseContent, diff.targetContent) ? (
          <p className="border-b border-border bg-warning/10 px-3 py-1 text-xs text-warning">Only line endings changed in this file.</p>
        ) : null}
        {placed.unplaced.length > 0 ? (
          <div className="space-y-1.5 border-b border-border p-3">
            <p className="text-xs text-muted-foreground">Comments on the file or on lines not in this diff</p>
            {placed.unplaced.map((thread) => (
              <div key={thread.id} className="max-w-3xl">
                {renderThread(thread)}
              </div>
            ))}
          </div>
        ) : null}
        <PrDiffFileView
          lines={lines}
          segments={segments}
          expandedGaps={expandedGaps}
          onExpandGap={(id) => setExpandedGaps((current) => new Set(current).add(id))}
          cursor={cursor}
          onPickLine={(index, comment) => {
            setCursor(index);
            if (comment) setComposerLine(index);
          }}
          threadsByLine={placed.byLine}
          renderThread={renderThread}
          composerLine={composerLine}
          composer={composer}
        />
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Review files of pull request ${pr.pullRequestId}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-40 flex flex-col bg-background text-foreground outline-none"
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-card px-3 text-sm">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-muted-foreground hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back <kbd className="ml-1 rounded-sm border border-border bg-muted px-1 font-mono text-2xs">Esc</kbd>
        </button>
        <span className="font-mono text-link">#{pr.pullRequestId}</span>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{pr.title}</h1>
        <PrDiffVoteSelect pr={pr} review={reviewQuery.data} voteMutation={actions.voteMutation} />
      </header>
      <div className="flex h-10 shrink-0 items-center gap-2.5 border-b border-border bg-muted/50 px-3 text-sm">
        {hasPreviousReview ? (
          <ToggleButton pressed={sinceOnly} onClick={() => setSinceOnly((value) => !value)}>
            Since your last review · {sincePaths.size} {sincePaths.size === 1 ? "file" : "files"}
          </ToggleButton>
        ) : null}
        <CommentFilterSelect value={fileFilter.comments} onChange={(comments) => setFileFilter({ ...fileFilter, comments })} />
        <label className="flex items-center gap-1.5" title="Show every line of the file, not only the changes (F)">
          <input type="checkbox" checked={fullFile} onChange={(event) => setFullFile(event.target.checked)} />
          Full file
        </label>
        <label className="flex items-center gap-1.5" title="Ignores whitespace at the start and end of lines (W)">
          <input type="checkbox" checked={ignoreWhitespace} onChange={(event) => setIgnoreWhitespace(event.target.checked)} />
          Ignore whitespace
        </label>
        <span className="flex-1" />
        {actions.actionError ? <span className="truncate text-xs text-destructive">{actions.actionError}</span> : null}
        <span className="text-muted-foreground">Viewed</span>
        <strong className="font-semibold tabular-nums">
          {viewedCount} / {allFiles.length}
        </strong>
        <span className="h-1.5 w-28 overflow-hidden rounded-full bg-border" aria-hidden="true">
          <span
            className="block h-full bg-success"
            style={{ width: `${allFiles.length ? (viewedCount / allFiles.length) * 100 : 0}%` }}
          />
        </span>
      </div>
      <div className="flex min-h-0 flex-1 gap-2 p-2">
        <section aria-label="Changed files" className="flex w-72 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane">
          <PrDiffFilterBar
            filter={fileFilter}
            onChange={setFileFilter}
            inputRef={filterInputRef}
            shown={listedCount}
            total={allFiles.length}
            onSubmit={() => {
              selectFile(files[0]);
              backToReview();
            }}
            onLeave={backToReview}
          />
          <div className="min-h-0 flex-1 overflow-auto">
            <PrDiffFileList
              rows={tree}
              selectedPath={selectedFile?.path ?? null}
              isViewed={(file) => isViewed(marks, file.path, targetCommit)}
              isNew={(file) => sincePaths.has(file.path)}
              commentCount={(file) => activeThreadCount(file.path)}
              emptyText={allFiles.length > 0 ? "No files match the filter." : undefined}
              onSelect={selectFile}
              onToggleViewed={toggleViewed}
            />
          </div>
          {hasPreviousReview ? (
            <p className="border-t border-border px-2.5 py-1.5 text-2xs text-muted-foreground">New = changed since your last review</p>
          ) : null}
        </section>
        <section aria-label="Diff" className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane">
          {selectedFile ? (
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 text-sm">
              <span className="min-w-0 truncate font-mono font-medium" title={selectedFile.path}>
                {selectedFile.originalPath ? `${selectedFile.originalPath} → ` : ""}
                {selectedFile.path}
              </span>
              {change ? <span className="shrink-0 rounded bg-muted px-1.5 text-2xs font-medium text-muted-foreground">{change.label}</span> : null}
              {diff && !unavailable ? (
                <span className="shrink-0 text-xs tabular-nums">
                  <span className="text-success">+{stats.added}</span> <span className="text-destructive">−{stats.removed}</span>
                </span>
              ) : null}
              <span className="flex-1" />
              <label className="flex shrink-0 items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isViewed(marks, selectedFile.path, targetCommit)}
                  onChange={() => toggleViewed(selectedFile)}
                />
                Viewed <kbd className="rounded-sm border border-border bg-muted px-1 font-mono text-2xs">V</kbd>
              </label>
              {fileUrl ? (
                <button
                  type="button"
                  onClick={() => void openExternalUrl(fileUrl)}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-input bg-field px-2 text-xs hover:bg-accent"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Open in Azure DevOps
                </button>
              ) : null}
            </div>
          ) : null}
          <div ref={diffScrollRef} className="min-h-0 flex-1 overflow-auto">
            {body}
          </div>
        </section>
      </div>
      <PrDiffShortcutBar unresolved={threads.filter((thread) => !thread.isResolved && thread.filePath).length} />
      {quickOpen ? (
        <PrDiffQuickOpen
          files={orderedFiles(buildFileTree(allFiles))}
          onPick={(file) => {
            setSelectedPath(file.path);
            setQuickOpen(false);
            backToReview();
          }}
          onClose={() => {
            setQuickOpen(false);
            backToReview();
          }}
        />
      ) : null}
    </div>
  );
}

/** The files to list (after the since-last-review and file filters) and which one is open. */
function useFileSelection(pr: ReviewPullRequestSummary, selectedPath: string | null, sinceOnly: boolean, filter: FileFilter) {
  const { changesQuery, reviewQuery, sincePaths } = usePrDiffData(pr, null, null);
  const allFiles = changesQuery.data?.files ?? [];
  const since = sinceOnly && sincePaths.size > 0 ? allFiles.filter((file) => sincePaths.has(file.path)) : allFiles;
  const listed = filterFiles(since, filter, reviewQuery.data?.threads ?? []);
  const tree = buildFileTree(listed);
  const ordered = orderedFiles(tree);
  const index = ordered.findIndex((file) => file.path === selectedPath);
  const selected = index >= 0 ? ordered[index] : (allFiles.find((file) => file.path === selectedPath) ?? null);
  const next = index >= 0 ? (ordered[index + 1] ?? null) : null;
  return [selected, next, allFiles, tree, listed.length] as const;
}
