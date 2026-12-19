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
import {
  buildDiffSteppers,
  useDiffPosition,
  usePendingDiffJump,
  type DiffScrollAlign,
  type PendingDiffJump,
} from "./useDiffPosition";
import { buildFileTree, changeLetter, orderedFiles, useCollapsedFolders } from "./fileTree";
import { useViewedMarks } from "./viewedStore";
import { useFileSelection, usePrDiffData } from "./usePrDiffData";
import { PrDiffFileSidebar } from "./PrDiffFileList";
import { PrDiffFileView } from "./PrDiffFileView";
import { placeThreads, sideHighlightRanges, type DiffSide } from "./threadPlacement";
import { pickLineThread, usePrDiffThreadRenderer } from "./PrDiffThread";
import { usePrDiffKeyboard } from "./usePrDiffKeyboard";
import { EMPTY_FILE_FILTER, isThreadShown, type FileFilter } from "./fileFilter";
import { PrDiffQuickOpen } from "./PrDiffQuickOpen";
import { PrDiffHeader, PrDiffShortcutBar, UnavailableNotice } from "./PrDiffChrome";
import { PrDiffFileHeader, PrDiffToolbar } from "./PrDiffToolbar";
import { clampFileListWidth, maxFileListWidth, useReviewPrefs, useWindowWidth } from "./reviewPrefs";
import { PrDiffRangeSelect, diffRangeKey, type DiffRange } from "./PrDiffRangeSelect";
import { PrDiffSearchBar, usePrDiffSearch } from "./PrDiffSearchBar";
import { PrDiffGlobalSearch } from "./PrDiffGlobalSearch";
import { nearestExpandedGapToFold, nearestGapToExpand, stepGapExpansion } from "./PrDiffGapBar";
import { PrDiffStickyScope } from "./PrDiffStickyScope";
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
  const [listFilter, setListFilter] = useState<FileFilter>(EMPTY_FILE_FILTER);
  const fileFilter = useMemo(() => ({ ...listFilter, comments: prefs.comments }), [listFilter, prefs.comments]);
  const setFileFilter = (next: FileFilter) => {
    setListFilter(next);
    if (next.comments !== prefs.comments) setPref("comments", next.comments);
  };
  const [caller, setCaller] = useState<string | null>(null);
  const [globalSearchSeq, setGlobalSearchSeq] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const [pendingJump, setPendingJump] = useState<PendingDiffJump | null>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const backToReview = () => window.setTimeout(() => rootRef.current?.focus(), 0);

  const actions = usePrReviewActions(pr);

  const [selectedFile, nextFile, allFiles, tree, listedCount] = useFileSelection(pr, selectedPath, sinceOnly, fileFilter, range);
  const { collapsedFolders, toggleFolder } = useCollapsedFolders(selectedFile?.path);
  const { changesQuery, iterationsQuery, commitsQuery, reviewQuery, diffQuery, fileStats, sincePaths, hasPreviousReview } =
    usePrDiffData(pr, selectedFile, nextFile, range, ignoreWhitespace);
  const changes = changesQuery.data;
  const { renderThread, mentionSearch, imageTarget, requestReply, toggleThreadStatus } =
    usePrDiffThreadRenderer(pr, actions, reviewQuery.data?.participants, backToReview);
  const targetCommit = changes?.targetCommitId ?? null;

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
  const { cursor, jumpSeq, setCursor, expandedGaps, setExpandedGaps } = useDiffPosition(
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
  usePendingDiffJump({
    pendingJump,
    setPendingJump,
    selectedPath: selectedFile?.path ?? null,
    ready: Boolean(diff),
    lines,
    segments,
    starts,
    threadLines: [...placed.byLine.keys()],
    setCursor,
    setExpandedGaps,
    onClearSelection: () => setSelectionAnchor(null),
  });
  useEffect(() => {
    rootRef.current?.focus();
  }, []);
  const files = orderedFiles(tree);

  const selectFile = (file: PrChangedFile | undefined) => { if (file) setSelectedPath(file.path); };
  const { checkViewed, viewedCount, setViewed, toggleViewed, markViewedAndNext } =
    useViewedMarks(pr, allFiles, files, targetCommit, selectFile);

  function moveCursor(index: number, options?: { keepAnchor?: boolean; align?: DiffScrollAlign }) {
    if (index < 0 || index >= lines.length) return;
    const gap = segments.find((segment) => segment.kind === "gap" && segment.rows.includes(lines[index]));
    if (gap?.kind === "gap") setExpandedGaps((prev) => stepGapExpansion(prev, gap.id, gap.rows.length, "all"));
    if (!options?.keepAnchor) setSelectionAnchor(null);
    setCursor(index, options?.align ?? "nearest");
  }

  function extendSelection(index: number) {
    if (index < 0 || index >= lines.length) return;
    if (selectionAnchor == null) setSelectionAnchor(cursor ?? index);
    moveCursor(index, { keepAnchor: true });
  }

  function closeComposer() {
    setComposerTarget(null);
    setSelectionAnchor(null);
    setTextSelection(null);
    backToReview();
  }

  const search = usePrDiffSearch(lines, selectedFile?.path ?? null, (idx) => moveCursor(idx, { align: "center" }), backToReview);

  useEffect(() => {
    if (!search.activeHit) return;
    diffScrollRef.current?.querySelector<HTMLElement>(".diff-code mark[aria-current]")
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [search.activeHit, cursor]);

  const { moveChange, moveThread } = buildDiffSteppers({
    files, selectedFile, starts, cursor, placedThreadLines: [...placed.byLine.keys()], threads, shownThread,
    onJumpInFile: (lineIndex) => moveCursor(lineIndex, { align: "center" }),
    onJumpOtherFile: (jump) => { setPendingJump(jump); setSelectedPath(jump.path); },
  });

  useRevealComposer(diffScrollRef, composerTarget);
  const closeCaller = () => { setCaller(null); backToReview(); };
  const closeGlobalSearch = () => { setGlobalSearchSeq(0); backToReview(); };
  const escape = useLayeredEscape(
    composerTarget ? closeComposer : caller ? closeCaller : globalSearchSeq > 0 ? closeGlobalSearch : search.open ? search.closeBar : null,
    onClose,
  );

  const split = prefs.split && selectedFile != null && !["A", "D"].includes(changeLetter(selectedFile.changeType).letter);
  const cursorThread = cursor != null ? pickLineThread(placed.byLine.get(cursor)) : null;
  const names = [...new Set(symbols(lines[cursor ?? -1]?.text ?? "").map(m => m[0]))];
  const onKeyDown = usePrDiffKeyboard({
    files, selectedFile, isViewed: checkViewed, selectFile, toggleViewed, markViewedAndNext,
    cursor, lineCount: lines.length, starts, moveCursor: (index) => moveCursor(index), extendSelection,
    openComposer: () => {
      if (textSelection) setComposerTarget({ kind: "lines", ...textSelection });
      else if (cursor != null) setComposerTarget({ kind: "lines", startIndex: selectionAnchor ?? cursor, endIndex: cursor, side: split ? side : "right" });
    },
    openFileComposer: () => { if (selectedFile) setComposerTarget({ kind: "file" }); },
    replyToThread: () => { if (cursorThread) requestReply(cursorThread); },
    toggleResolveThread: () => { if (cursorThread) toggleThreadStatus(cursorThread); },
    expandGapNearCursor: () => {
      const target = nearestGapToExpand(lines, segments, expandedGaps, cursor);
      if (target) setExpandedGaps((prev) => stepGapExpansion(prev, target.id, target.totalRows, target.action));
    },
    collapseGaps: () => {
      const id = nearestExpandedGapToFold(lines, segments, expandedGaps, cursor);
      if (id != null) setExpandedGaps((prev) => stepGapExpansion(prev, id, 0, "fold"));
    },
    openSearch: () => {
      const text = window.getSelection()?.toString().trim();
      if (text) search.setQueryAndJump(text);
      search.openBar();
    },
    openGlobalSearch: () => setGlobalSearchSeq((seq) => seq + 1),
    openInBrowser: () => {
      const url = selectedFile ? fileWebUrl(pr.webUrl, selectedFile.path) : null;
      if (url) void openExternalUrl(url);
    },
    toggleWhitespace: () => setPref("ignoreWhitespace", (value) => !value),
    toggleFullFile: () => setPref("fullFile", (value) => !value),
    toggleSplit: () => setPref("split", (value) => !value),
    setSide: split ? setSide : undefined,
    toggleFileList: () => setPref("fileListHidden", (value) => !value),
    moveChange, moveThread,
    focusFilter: () => {
      if (!prefs.fileListHidden) { filterInputRef.current?.focus(); filterInputRef.current?.select(); return; }
      setPref("fileListHidden", false);
      window.setTimeout(() => { filterInputRef.current?.focus(); filterInputRef.current?.select(); }, 0);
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
          onGapAction={(id, totalRows, action) => setExpandedGaps((prev) => stepGapExpansion(prev, id, totalRows, action))}
          cursor={cursor}
          jumpSeq={jumpSeq}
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
        <PrDiffFileSidebar
          hidden={prefs.fileListHidden}
          width={listWidth}
          maxWidth={listMax}
          onResize={(width) => setPref("fileListWidth", width)}
          fileFilter={fileFilter}
          onFilterChange={setFileFilter}
          filterInputRef={filterInputRef}
          listedCount={listedCount}
          totalCount={allFiles.length}
          onFilterSubmit={() => { selectFile(files[0]); backToReview(); }}
          onFilterLeave={backToReview}
          hasPreviousReview={hasPreviousReview}
          tree={tree}
          selectedPath={selectedFile?.path ?? null}
          isViewed={checkViewed}
          isNew={(file) => sincePaths.has(file.path)}
          commentCount={(file) => activeThreadCount(file.path)}
          fileStats={fileStats}
          collapsedFolders={collapsedFolders}
          onToggleFolder={toggleFolder}
          onSelect={selectFile}
          onToggleViewed={toggleViewed}
          onSetViewed={setViewed}
        />
        <section aria-label="Diff" className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane">
          {selectedFile ? (
            <PrDiffFileHeader
              file={selectedFile}
              stats={diff && !unavailable ? stats : null}
              viewed={checkViewed(selectedFile)}
              onToggleViewed={() => toggleViewed(selectedFile)}
              fileUrl={fileUrl}
              listHidden={prefs.fileListHidden}
              changePosition={changePosition}
              onToggleList={() => setPref("fileListHidden", (value) => !value)}
              onCommentFile={() => setComposerTarget({ kind: "file" })}
              onCommentSelection={textSelection ? () => setComposerTarget({ kind: "lines", ...textSelection }) : undefined}
              onOpenSearch={search.openBar}
              onOpenGlobalSearch={() => setGlobalSearchSeq((seq) => seq + 1)}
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
            <div className="relative flex min-h-0 min-w-0 flex-1">
              {diff && !unavailable ? (
                <PrDiffStickyScope
                  lines={lines}
                  language={language}
                  scrollContainerRef={diffScrollRef}
                  onJump={(idx) => moveCursor(idx, { align: "center" })}
                />
              ) : null}
              <div ref={diffScrollRef} onMouseUp={() => setTextSelection(readCodeSelection(diffScrollRef.current))} className="min-h-0 min-w-0 flex-1 overflow-auto">
                {body}
              </div>
            </div>
            {diff && !unavailable ? (
              <PrDiffOverview lines={lines} split={split} scrollRef={diffScrollRef} moves={coloring.moves} threadLines={[...placed.byLine.keys()]} cursor={cursor} onJump={(idx) => moveCursor(idx, { align: "center" })} />
            ) : null}
          </div>
        </section>
        {globalSearchSeq > 0 ? (
          <PrDiffGlobalSearch
            pr={pr}
            changes={changes}
            files={files}
            ignoreWhitespace={ignoreWhitespace}
            focusSeq={globalSearchSeq}
            onJump={(path, lineIndex) => {
              if (selectedFile?.path === path) moveCursor(lineIndex, { align: "center" });
              else {
                setPendingJump({ kind: "line", path, line: lineIndex });
                setSelectedPath(path);
              }
            }}
            onClose={closeGlobalSearch}
          />
        ) : null}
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
