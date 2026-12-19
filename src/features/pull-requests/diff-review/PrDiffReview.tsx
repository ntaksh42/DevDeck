import { useEffect, useMemo, useRef, useState } from "react";
import {
  commandErrorMessage,
  type PrChangedFile,
  type PrThread,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { ErrorState, LoadingState } from "@/components/StateDisplay";
import { usePrReviewActions } from "../usePrReviewActions";
import {
  buildSegments,
  changeStarts,
  enclosingDeclaration,
  isLineEndingOnlyChange,
} from "./diffModel";
import { PrCallers } from "./PrCallers";
import { fileWebUrl } from "./openPrDiffReview";
import { useLayeredEscape, useRevealComposer } from "./useLayeredEscape";
import { symbols } from "./callers";
import { PrDiffOverview } from "./PrDiffOverview";
import { useDiffModel } from "./useDiffModel";
import { useDiffPosition } from "./useDiffPosition";
import { buildFileTree, changeLetter, orderedFiles } from "./fileTree";
import { isViewed, useViewedMarks } from "./viewedStore";
import { useFileSelection, usePrDiffData } from "./usePrDiffData";
import { PrDiffFileList } from "./PrDiffFileList";
import { PrDiffFileView } from "./PrDiffFileView";
import { placeThreads, sideHighlightRanges, type DiffSide } from "./threadPlacement";
import { usePrDiffThreadRenderer } from "./PrDiffThread";
import { nextChangeTarget, nextThreadTarget, usePrDiffKeyboard } from "./usePrDiffKeyboard";
import { EMPTY_FILE_FILTER, isThreadShown, type FileFilter } from "./fileFilter";
import { PrDiffFilterBar } from "./PrDiffFilterBar";
import { PrDiffQuickOpen } from "./PrDiffQuickOpen";
import { PrDiffHeader, PrDiffShortcutBar, UnavailableNotice } from "./PrDiffChrome";
import { PrDiffFileHeader, PrDiffToolbar } from "./PrDiffToolbar";
import { PaneSplitter } from "./PaneSplitter";
import { clampFileListWidth, maxFileListWidth, useReviewPrefs, useWindowWidth } from "./reviewPrefs";
import { PrDiffRangeSelect, diffRangeKey, type DiffRange } from "./PrDiffRangeSelect";
import { PrDiffSearchBar, usePrDiffSearch } from "./PrDiffSearchBar";
import { isImageFilePath, PrDiffImageView } from "./PrDiffImageView";
import { PrDiffLineComposer, type ComposerTarget } from "./PrDiffLineComposer";
import { readCodeSelection, type CodeTextSelection } from "./diffTextSelection";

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
  const [range, setRange] = useState<DiffRange>({ kind: "all" });
  const [sinceOnly, setSinceOnly] = useState(false);
  const [prefs, setPref] = useReviewPrefs();
  const { ignoreWhitespace, fullFile } = prefs;
  const listMax = maxFileListWidth(useWindowWidth());
  const listWidth = clampFileListWidth(prefs.fileListWidth, listMax);
  const [side, setSide] = useState<DiffSide>("right");
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(null);
  const [textSelection, setTextSelection] = useState<CodeTextSelection | null>(null);
  const [composerTarget, setComposerTarget] = useState<ComposerTarget | null>(null);
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(new Set());
  const [listFilter, setListFilter] = useState<FileFilter>(EMPTY_FILE_FILTER);
  const fileFilter = useMemo(() => ({ ...listFilter, comments: prefs.comments }), [listFilter, prefs.comments]);
  const setFileFilter = (next: FileFilter) => {
    setListFilter(next);
    if (next.comments !== prefs.comments) setPref("comments", next.comments);
  };
  const [caller, setCaller] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [pendingJump, setPendingJump] = useState<{ kind: "thread" | "change"; path: string; edge: "first" | "last" } | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);

  const actions = usePrReviewActions(pr);

  const [selectedFile, nextFile, allFiles, tree, listedCount] = useFileSelection(pr, selectedPath, sinceOnly, fileFilter, range);
  const { changesQuery, iterationsQuery, commitsQuery, reviewQuery, diffQuery, fileStats, sincePaths, hasPreviousReview } =
    usePrDiffData(pr, selectedFile, nextFile, range, ignoreWhitespace);
  const changes = changesQuery.data;
  const { renderThread, mentionSearch, imageTarget } = usePrDiffThreadRenderer(pr, actions, reviewQuery.data?.participants);
  const targetCommit = changes?.targetCommitId ?? null;
  const { marks, setViewed, toggleViewed } = useViewedMarks(pr, targetCommit);

  const diff = diffQuery.data;
  const { lines, coloring, language, stats } = useDiffModel(diff, ignoreWhitespace);
  const threads = reviewQuery.data?.threads ?? [];
  const activeThreadCount = (path: string) =>
    threads.filter((thread) => thread.filePath === path && !thread.isResolved && thread.comments.some((c) => !c.isSystem)).length;
  const shownThread = (thread: PrThread) => isThreadShown(thread, fileFilter.comments);
  const fileThreads = useMemo(
    () => threads.filter((thread) => thread.filePath === selectedFile?.path && isThreadShown(thread, fileFilter.comments)),
    [threads, selectedFile?.path, fileFilter.comments],
  );
  const placed = useMemo(() => placeThreads(lines, fileThreads), [lines, fileThreads]);
  const threadHighlights = useMemo(() => sideHighlightRanges(lines, fileThreads), [lines, fileThreads]);
  const composerLine = composerTarget?.kind === "lines" ? Math.max(composerTarget.startIndex, composerTarget.endIndex) : null;
  const segments = useMemo(() => {
    if (fullFile) return lines.length > 0 ? [{ kind: "rows" as const, rows: lines }] : [];
    const keep = new Set(placed.byLine.keys());
    if (composerLine != null) keep.add(composerLine);
    return buildSegments(lines, { keep });
  }, [lines, placed, composerLine, fullFile]);
  const starts = useMemo(() => changeStarts(lines), [lines]);
  const positionKey = diff ? JSON.stringify([
    diffRangeKey(range), changes?.baseCommitId, targetCommit, diff.filePath, ignoreWhitespace,
  ]) : null;
  const { cursor, setCursor, expandedGaps, setExpandedGaps } = useDiffPosition(
    positionKey, starts[0] ?? (lines.length ? 0 : null), diffScrollRef,
  );
  const current = Math.max(1, starts.filter((start) => start <= (cursor ?? -1)).length);
  const active = cursor == null ? null : lines[cursor];
  const lineNumber = active?.targetLine ?? active?.baseLine;
  const declaration = useMemo(() => cursor == null ? null : enclosingDeclaration(lines, cursor - 1, language),
    [lines, cursor, language]);
  const changePosition = starts.length ? { current, total: starts.length, lineNumber, declaration } : null;

  const selectionRange =
    cursor != null && selectionAnchor != null && selectionAnchor !== cursor
      ? { start: Math.min(selectionAnchor, cursor), end: Math.max(selectionAnchor, cursor) }
      : null;

  useEffect(() => {
    setCaller(null);
    setComposerTarget(null);
    setSelectionAnchor(null);
    setTextSelection(null);
    setSide("right");
  }, [selectedFile?.path, ignoreWhitespace, range]);
  useEffect(() => {
    if (pendingJump && pendingJump.path === selectedFile?.path) {
      if (!diff) return;
      const list = pendingJump.kind === "thread" ? [...placed.byLine.keys()].sort((a, b) => a - b) : starts;
      const line = pendingJump.edge === "first" ? list[0] : list[list.length - 1];
      if (line != null && line === cursor) {
        diffScrollRef.current?.querySelector<HTMLElement>(`[data-diff-line="${line}"]`)?.scrollIntoView?.({ block: "nearest" });
      }
      setCursor(line ?? (lines.length > 0 ? 0 : null));
      setSelectionAnchor(null);
      setPendingJump(null);
    }
  }, [starts, lines.length, pendingJump, diff, placed, selectedFile?.path, cursor, setCursor]);
  useEffect(() => {
    rootRef.current?.focus();
  }, []);
  const files = orderedFiles(tree);
  useEffect(() => {
    if (files.length > 0 && (!selectedPath || !allFiles.some((f) => f.path === selectedPath))) {
      setSelectedPath(files[0].path);
    }
  }, [files, selectedPath, allFiles]);

  const viewedCount = allFiles.filter((file) => isViewed(marks, file.path, targetCommit)).length;

  function selectFile(file: PrChangedFile | undefined) {
    if (file) setSelectedPath(file.path);
  }

  function toggleFolder(folderPath: string) {
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  }

  function moveCursor(index: number, keepAnchor = false) {
    if (index < 0 || index >= lines.length) return;
    const gap = segments.find((segment) => segment.kind === "gap" && segment.rows.includes(lines[index]));
    if (gap?.kind === "gap") setExpandedGaps((current) => new Set(current).add(gap.id));
    if (!keepAnchor) setSelectionAnchor(null);
    setCursor(index);
  }

  function extendSelection(index: number) {
    if (index < 0 || index >= lines.length) return;
    if (selectionAnchor == null) setSelectionAnchor(cursor ?? index);
    moveCursor(index, true);
  }

  function backToReview() {
    window.setTimeout(() => rootRef.current?.focus(), 0);
  }

  function closeComposer() {
    setComposerTarget(null);
    setSelectionAnchor(null);
    setTextSelection(null);
    backToReview();
  }

  const search = usePrDiffSearch(lines, selectedFile?.path ?? null, (idx) => moveCursor(idx), backToReview);

  useEffect(() => {
    if (!search.activeHit) return;
    diffScrollRef.current?.querySelector<HTMLElement>('.diff-code mark[aria-current]')
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [search.activeHit, cursor]);

  function moveChange(direction: 1 | -1) {
    const index = selectedFile ? files.findIndex((file) => file.path === selectedFile.path) : -1;
    const target = nextChangeTarget(starts, cursor, direction, files, index);
    if (!target) return;
    if ("line" in target) moveCursor(target.line);
    else {
      setPendingJump({ kind: "change", path: target.file.path, edge: target.edge });
      setSelectedPath(target.file.path);
    }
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
      setPendingJump({ kind: "thread", path: target.file.path, edge: target.edge });
      setSelectedPath(target.file.path);
    }
  }

  useRevealComposer(diffScrollRef, composerTarget);
  const closeCaller = () => { setCaller(null); backToReview(); };
  const escape = useLayeredEscape(composerTarget ? closeComposer : caller ? closeCaller : search.open ? search.closeBar : null, onClose);

  const split = prefs.split && selectedFile != null && !["A", "D"].includes(changeLetter(selectedFile.changeType).letter);
  const names = [...new Set(symbols(lines[cursor ?? -1]?.text ?? "").map(m => m[0]))];
  const onKeyDown = usePrDiffKeyboard({
    files,
    selectedFile,
    isViewed: (file) => isViewed(marks, file.path, targetCommit),
    selectFile,
    toggleViewed,
    cursor,
    lineCount: lines.length,
    starts,
    moveCursor: (index) => moveCursor(index),
    extendSelection,
    openComposer: () => {
      if (textSelection) setComposerTarget({ kind: "lines", ...textSelection });
      else if (cursor != null) setComposerTarget({ kind: "lines", startIndex: selectionAnchor ?? cursor, endIndex: cursor, side: split ? side : "right" });
    },
    openFileComposer: () => {
      if (selectedFile) setComposerTarget({ kind: "file" });
    },
    openSearch: () => {
      const text = window.getSelection()?.toString().trim();
      if (text) search.setQueryAndJump(text);
      search.openBar();
    },
    openInBrowser: () => {
      const url = selectedFile ? fileWebUrl(pr.webUrl, selectedFile.path) : null;
      if (url) void openExternalUrl(url);
    },
    toggleWhitespace: () => setPref("ignoreWhitespace", (value) => !value),
    toggleFullFile: () => setPref("fullFile", (value) => !value),
    toggleSplit: () => setPref("split", (value) => !value),
    setSide: split ? setSide : undefined,
    toggleFileList: () => setPref("fileListHidden", (value) => !value),
    moveChange,
    moveThread,
    focusFilter: () => {
      setPref("fileListHidden", false);
      window.setTimeout(() => {
        filterInputRef.current?.focus();
        filterInputRef.current?.select();
      }, 0);
    },
    openQuickOpen: () => setQuickOpen(true),
    close: escape.press,
  });

  const composerElement =
    composerTarget && selectedFile ? (
      <PrDiffLineComposer
        pr={pr}
        filePath={selectedFile.path}
        lines={lines}
        target={composerTarget}
        actions={actions}
        mentionSearch={mentionSearch}
        imageTarget={imageTarget}
        onClose={closeComposer}
      />
    ) : null;

  const unavailable = diff?.targetUnavailableReason ?? diff?.baseUnavailableReason ?? null;
  const isImageBinary = Boolean(selectedFile && unavailable === "binary" && isImageFilePath(selectedFile.path));
  const fileUrl = selectedFile ? fileWebUrl(pr.webUrl, selectedFile.path) : null;

  const onPickLine = (index: number, comment: boolean, extend?: boolean, picked: DiffSide = "right") => {
    setSide(picked);
    const anchor = extend ? (selectionAnchor ?? cursor ?? index) : null;
    setSelectionAnchor(anchor);
    setTextSelection(null);
    setCursor(index);
    if (comment) setComposerTarget({ kind: "lines", startIndex: anchor ?? index, endIndex: index, side: picked });
  };

  let body;
  if (changesQuery.isError) body = <ErrorState message={commandErrorMessage(changesQuery.error)} />;
  else if (!changes) body = <LoadingState />;
  else if (!selectedFile) body = <p className="p-4 text-sm text-muted-foreground">No changed files.</p>;
  else if (diffQuery.isError) body = <ErrorState message={commandErrorMessage(diffQuery.error)} />;
  else if (!diff) body = <LoadingState />;
  else if (isImageBinary) body = <PrDiffImageView pr={pr} file={selectedFile} changes={changes} fileUrl={fileUrl} />;
  else if (unavailable) body = <UnavailableNotice reason={unavailable} url={fileUrl} />;
  else {
    body = (
      <>
        {selectedFile.originalPath && stats.added === 0 && stats.removed === 0 ? (
          <p className="border-b border-border bg-info/10 px-3 py-1 text-xs text-info">Renamed without content changes.</p>
        ) : null}
        {isLineEndingOnlyChange(diff.baseContent, diff.targetContent) ? (
          <p className="border-b border-border bg-warning/10 px-3 py-1 text-xs text-warning">Only line endings changed in this file.</p>
        ) : null}
        {composerTarget?.kind === "file" ? <div className="border-b border-border p-3"><div className="max-w-3xl">{composerElement}</div></div> : null}
        {placed.unplaced.length > 0 ? (
          <div className="space-y-1.5 border-b border-border p-3">
            <p className="text-xs text-muted-foreground">Comments on the file or on lines not in this diff</p>
            {placed.unplaced.map((thread) => <div key={thread.id} className="max-w-3xl">{renderThread(thread)}</div>)}
          </div>
        ) : null}
        <PrDiffFileView
          lines={lines}
          segments={segments}
          expandedGaps={expandedGaps}
          onExpandGap={(id) => setExpandedGaps((current) => new Set(current).add(id))}
          cursor={cursor}
          selectionRange={selectionRange}
          searchMatches={search.byLine}
          activeSearchHit={search.activeHit}
          searchScope={search.scope}
          threadHighlights={threadHighlights}
          side={side}
          composing={composerTarget?.kind === "lines" ? composerTarget : null}
          onCallers={setCaller}
          onPickLine={onPickLine}
          threadsByLine={placed.byLine}
          renderThread={renderThread}
          composerLine={composerLine}
          composer={composerTarget?.kind === "lines" ? composerElement : null}
          split={split}
          wrap={prefs.wrapLines}
          coloring={coloring}
          splitRatio={prefs.splitRatio}
          onSplitRatio={(ratio) => setPref("splitRatio", ratio)}
          language={language}
          changeLabel={changePosition && active?.kind !== "context" ? `${current} / ${starts.length} · L${lineNumber}` : null}
          scrollContainerRef={diffScrollRef}
        />
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      role="dialog"
      data-diff-review
      aria-modal="true"
      aria-label={`Review files of pull request ${pr.pullRequestId}`}
      tabIndex={-1}
      onKeyDown={event => {
        if (escape.ignore(event)) return;
        if (event.key === "F12" && event.shiftKey && cursor != null && !composerTarget && !quickOpen &&
            !(event.target as HTMLElement).closest("input,textarea,[contenteditable=true]")) {
          event.preventDefault();
          event.stopPropagation();
          if (names.length) setCaller(names[0]);
        } else onKeyDown(event);
      }}
      className="fixed inset-0 z-40 flex flex-col bg-background text-foreground outline-none"
    >
      <PrDiffHeader pr={pr} review={reviewQuery.data} voteMutation={actions.voteMutation} onClose={onClose} />
      <PrDiffToolbar
        prefs={prefs}
        setPref={setPref}
        rangeSlot={
          <PrDiffRangeSelect
            range={range}
            iterations={iterationsQuery.data ?? []}
            commits={commitsQuery.data ?? []}
            onChange={(next) => {
              setRange(next);
              setSinceOnly(false);
            }}
          />
        }
        since={{ available: hasPreviousReview && range.kind === "all", pressed: sinceOnly, count: sincePaths.size, toggle: () => setSinceOnly((v) => !v) }}
        viewedCount={viewedCount}
        fileCount={allFiles.length}
        actionError={actions.actionError ?? null}
      />
      <div className="flex min-h-0 flex-1 p-2">
        <section
          aria-label="Changed files"
          style={{ width: listWidth }}
          className={`${prefs.fileListHidden ? "hidden" : "flex"} shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane`}
        >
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
            compact={listWidth < 280}
          />
          <div className="min-h-0 flex-1 overflow-auto">
            <PrDiffFileList
              rows={tree}
              selectedPath={selectedFile?.path ?? null}
              isViewed={(file) => isViewed(marks, file.path, targetCommit)}
              isNew={(file) => sincePaths.has(file.path)}
              commentCount={(file) => activeThreadCount(file.path)}
              fileStats={fileStats}
              collapsedFolders={collapsedFolders}
              onToggleFolder={toggleFolder}
              emptyText={allFiles.length > 0 ? "No files match the filter." : undefined}
              onSelect={selectFile}
              onToggleViewed={toggleViewed}
              onSetViewed={setViewed}
            />
          </div>
          {hasPreviousReview ? (
            <p className="border-t border-border px-2.5 py-1.5 text-2xs text-muted-foreground">New = changed since your last review</p>
          ) : null}
        </section>
        {prefs.fileListHidden ? null : (
          <PaneSplitter width={listWidth} max={listMax} onResize={(width) => setPref("fileListWidth", width)} />
        )}
        <section aria-label="Diff" className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane">
          {selectedFile ? (
            <PrDiffFileHeader
              file={selectedFile}
              stats={diff && !unavailable ? stats : null}
              viewed={isViewed(marks, selectedFile.path, targetCommit)}
              onToggleViewed={() => toggleViewed(selectedFile)}
              fileUrl={fileUrl}
              listHidden={prefs.fileListHidden}
              changePosition={changePosition}
              onToggleList={() => setPref("fileListHidden", (value) => !value)}
              onCommentFile={() => setComposerTarget({ kind: "file" })}
              onCommentSelection={textSelection ? () => setComposerTarget({ kind: "lines", ...textSelection }) : undefined}
              onOpenSearch={search.openBar}
            />
          ) : null}
          {search.open ? (
            <PrDiffSearchBar
              inputRef={search.inputRef} query={search.query} caseSensitive={search.caseSensitive}
              matchIndex={search.matchIndex} matchCount={search.matchCount}
              scope={search.scope} onScopeChange={search.setScope}
              onQueryChange={search.setQueryAndJump} onToggleCase={search.toggleCase}
              onStep={search.step} onClose={search.closeBar}
            />
          ) : null}
          <div className="flex min-h-0 flex-1">
            <div ref={diffScrollRef} onMouseUp={() => setTextSelection(readCodeSelection(diffScrollRef.current))} className="min-h-0 min-w-0 flex-1 overflow-auto">
              {body}
            </div>
            {diff && !unavailable ? (
              <PrDiffOverview lines={lines} split={split} scrollRef={diffScrollRef} moves={coloring.moves} threadLines={[...placed.byLine.keys()]} cursor={cursor} onJump={(idx) => moveCursor(idx)} />
            ) : null}
          </div>
        </section>
        {caller && <PrCallers key={caller} pr={pr} name={caller} names={names} onChange={setCaller} close={closeCaller} />}
      </div>
      {escape.hint}
      <PrDiffShortcutBar unresolved={threads.filter((thread) => !thread.isResolved && thread.filePath).length} />
      {quickOpen ? (
        <PrDiffQuickOpen
          files={orderedFiles(buildFileTree(allFiles))}
          onPick={(file) => { setSelectedPath(file.path); setQuickOpen(false); backToReview(); }}
          onClose={() => { setQuickOpen(false); backToReview(); }}
        />
      ) : null}
    </div>
  );
}
