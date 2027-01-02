import { GeneralComments, useGeneralComments } from "./GeneralComments";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"; import { flushSync } from "react-dom";
import { type PrChangedFile, type PrThread, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";
import { usePrReviewActions } from "../usePrReviewActions";
import { buildSegments, changeStarts } from "./diffModel";
import { useCrossFile } from "./useCrossFile";
import { symbols } from "./callers";
import { symbolsToLookUp } from "./symbolAtCaret";
import { fileWebUrl, type LinkedDiff } from "./openPrDiffReview"; import { placeToReturn, useRememberPlace } from "./reviewPlace";
import { jumpBack, MOVES_LINES, useFileReturn } from "./keepPlace"; import { pageDiff } from "./pageDiff";
import { useCopyDiffLink } from "./useCopyDiffLink";
import { useLayeredEscape, useRevealComposer, useReviewDialogFocus } from "./useLayeredEscape";
import { PrDiffOverview } from "./PrDiffOverview";
import { useDiffModel } from "./useDiffModel";
import { useDiffCorpus, useDiffCorpusPriority } from "./useDiffCorpus";
import { buildDiffSteppers, fileSection, linkedThreadJump, showFileTop, useDiffPosition, usePendingDiffJump, type DiffScrollAlign, type PendingDiffJump } from "./useDiffPosition";
import { changeLetter, useCollapsedFolders } from "./fileTree";
import { useViewedMarks } from "./viewedStore";
import { useOpenFileDiff, usePrDiffData, useSelectedFiles } from "./usePrDiffData";
import { useFileThreads } from "./useFileThreads";
import { useReviewComments } from "./useReviewComments";
import { testCounterpart } from "./testCounterpart";
import { PrDiffFileSidebar } from "./PrDiffFileSidebar";
import { PrDiffFileView } from "./PrDiffFileView";
import { PrDiffAllFiles } from "./PrDiffAllFiles";
import type { DiffSide } from "./threadPlacement";
import { pickLineThread, usePrDiffThreadRenderer } from "./PrDiffThread";
import { nextUnviewedFile, usePrDiffKeyboard } from "./usePrDiffKeyboard"; import { splitLineStep } from "./splitCursor";
import { activeCommentCounter, filterConditions, isFileFilterActive, isThreadShown } from "./fileFilter";
import { useCodeSearch } from "./useCodeSearch";
import { useFileListFilter, useRecentFiles } from "./useFileSearch";
import { ReviewQuickOpen } from "./ReviewQuickOpen";
import { myVoteLabel, PrDiffHeader } from "./PrDiffChrome"; import { PrDiffShortcutBar } from "./PrDiffShortcutBar";
import { PrDiffToolbar } from "./PrDiffToolbar"; import { PrDiffVotes } from "./PrDiffVotes";
import { PrDiffFileHeader } from "./PrDiffFileHeader";
import { clampFileListWidth, maxFileListWidth, useReviewPrefs, useWindowWidth } from "./reviewPrefs"; import { useDiffZoom } from "./useDiffZoom"; import { useAutoUnified } from "./useAutoUnified"; import { openingRange, useOpeningFallback } from "./openingRange"; import { lineOnSide } from "./splitPairs";
import { PrDiffRangeSelect, diffRangeKey, sinceToggle, stepCommit } from "./PrDiffRangeSelect";
import { PrDiffSearchBar, usePrDiffSearch, useRevealHit } from "./PrDiffSearchBar";
import { cursorAfterGapAction, nearestExpandedGapToFold, nearestGapToExpand, stepGapExpansion, type GapAction } from "./PrDiffGapBar";
import { PrDiffStickyScope } from "./PrDiffStickyScope";
import { FileNotices, getSvgDataUrls, insteadOfLines, NewPushNotice } from "./FileNotices";
import { isMarkdown } from "./MarkdownDiffView"; import { isSvgFilePath } from "./svgImageUrl";
import type { ComposerTarget } from "./PrDiffLineComposer";
import { ReviewComposer } from "./ReviewComposer";
import { ReviewPanels, type ReviewPanel } from "./ReviewPanels";
import { ReviewToolsMenu } from "./ReviewToolsMenu";
import { askAgentAbout, ReviewAgentPanel } from "./ReviewAgentPanel";
import { SubmitReviewDialog } from "./SubmitReviewDialog";
import { reviewTools, toolForKey } from "./reviewTools";
import { keepSelectionOnSide, readCodeSelection, trimDoubleClickSpace, type CodeTextSelection } from "./diffTextSelection"; import { activeLineText, readSelectionText, useDiffCaret } from "./diffCaret"; import { arrowStep, lineFromView } from "./arrowStep"; import { withoutEmptyEnd } from "./caretMoves"; import { useCaretMoves, type CaretPlace } from "./useCaretMoves";
export function PrDiffReview({ pr, initialPath, initialThread, linked, resumeReview, nextPr, onOpenNext, onSent, onClose }: { pr: ReviewPullRequestSummary; initialPath?: string; initialThread?: LinkedDiff["thread"]; linked?: boolean; resumeReview?: boolean; nextPr?: ReviewPullRequestSummary | null; onOpenNext?: () => void; onSent?: (vote: number | null, moveOn: boolean) => void; onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const diffScrollRef = useRef<HTMLDivElement>(null);
  const markdownTrigger = useRef<HTMLButtonElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const backToReview = useCallback(() => void window.setTimeout(() => rootRef.current?.focus(), 0), []);
  const [back] = useState(() => (linked || initialPath || initialThread ? null : placeToReturn(pr)));
  const [selectedPath, setSelectedPath] = useState<string | null>(initialPath ?? back?.path ?? null); const [svgMode, setSvgMode] = useState<"image" | "source">("image");
  const [range, setRange] = useState(() => back?.range ?? openingRange(pr, !!(initialPath || initialThread)));
  const [savedPrefs, saveToDisk] = useReviewPrefs();
  const { prefs, savePref, asUnified } = useAutoUnified(diffScrollRef, savedPrefs, saveToDisk, () => keepPlace()); const diffZoom = useDiffZoom(diffScrollRef, prefs.zoom, savePref);
  const setPref: typeof savePref = (key, value) => { if (MOVES_LINES.has(key)) keepPlace(); savePref(key, value); };
  const { ignoreWhitespace, allFiles: onePage } = prefs;
  const listMax = maxFileListWidth(useWindowWidth());
  const listWidth = clampFileListWidth(prefs.fileListWidth, listMax);
  const [side, setSide] = useState<DiffSide>("right");
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(null);
  const [textSelection, setTextSelection] = useState<CodeTextSelection | null>(null);
  const [composerTarget, setComposerTarget] = useState<ComposerTarget | null>(null);
  const openTarget = useRef(composerTarget); openTarget.current = composerTarget; const composerPath = useRef<string | undefined>(undefined);
  const [fileFilter, setFileFilter] = useFileListFilter(pr, prefs.comments, (value) => setPref("comments", value));
  const [panel, setPanel] = useState<ReviewPanel | null>(null);
  const [submitting, setSubmitting] = useState(false); const [votesOpen, setVotesOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState<string | null>(null); // The text it opens with.
  const [pendingJump, setPendingJump] = useState<PendingDiffJump | null>(initialThread ? linkedThreadJump(initialThread) : back?.jump ?? null);
  const openedClosed = useState<ReadonlySet<number>>(() => new Set(initialThread && [initialThread.id]));
  const data = usePrDiffData(pr, range);
  const actions = usePrReviewActions(pr, data.whole?.targetCommitId ?? undefined);
  const { changes, latest, reviewQuery, sincePaths, previousCommit, iterations, commits } = data;
  const threads = useMemo(() => reviewQuery.data?.threads ?? [], [reviewQuery.data]);
  const targetCommit = changes?.targetCommitId ?? null;
  const { checkViewed, viewedCount, setViewed, toggleViewed, settling } = useViewedMarks(pr, changes?.files ?? [], targetCommit, data.whole);
  const corpus = useDiffCorpus(pr, changes, ignoreWhitespace);
  const { allFiles, tree, files, selected: selectedFile, next } = useSelectedFiles(changes, threads, selectedPath, fileFilter, checkViewed, data.comparedPaths, corpus.stats);
  const { collapsedFolders, toggleFolder } = useCollapsedFolders(selectedFile?.path,
    isFileFilterActive(fileFilter) ? filterConditions(fileFilter).join() : "");
  const recent = useRecentFiles(selectedFile?.path);
  const { data: diff, error: diffError } = useOpenFileDiff(pr, changes, selectedFile, next);
  const { lines, coloring, language, stats, computing } = useDiffModel(diff, ignoreWhitespace);
  const { repeated, dimRepeats, setDimRepeats, lineMarks } = useCrossFile(corpus, panel?.kind === "repeated");
  const waitingForFile = !diffError && (!diff || computing);
  useDiffCorpusPriority(corpus.setReadPriority, selectedFile?.path, waitingForFile,
    panel?.kind === "search" || panel?.kind === "repeated" || dimRepeats || fileFilter.sort === "lines" || quickOpen != null);
  const { dimmed } = useMemo(() => lineMarks(selectedFile?.path ?? "", lines), [lineMarks, selectedFile?.path, lines]);
  const svgDataUrls = useMemo(() => getSvgDataUrls(selectedFile, diff, svgMode === "image"), [selectedFile, diff, svgMode]);
  const { renderThread: drawThread, mentionSearch, imageTarget, requestReply, toggleThreadStatus, setThreadStatus } =
    usePrDiffThreadRenderer(pr, actions, reviewQuery.data?.participants, backToReview, prefs.foldComments);
  const comments = useReviewComments({ pr, range, shown: changes, latest, actions, mentionSearch, drawThread, backToReview, folded: prefs.foldComments });
  const { placed, highlights, noteById, closed, settled } = useFileThreads({
    pr, file: selectedFile, diff, lines, shown: changes, latest, threads, notes: comments.visible, filter: fileFilter.comments, openedClosed,
  });
  const renderThread = useCallback((thread: PrThread) => comments.renderThread(thread, lines, noteById), [comments.renderThread, lines, noteById]);
  const composerLine = composerTarget?.kind === "lines" ? Math.max(composerTarget.startIndex, composerTarget.endIndex) : null;
  const fullFile = prefs.fullFile && !onePage;
  const segments = useMemo(() => {
    if (fullFile) return lines.length > 0 ? [{ kind: "rows" as const, rows: lines }] : [];
    const keep = new Set(placed.byLine.keys());
    if (composerLine != null) keep.add(composerLine);
    return buildSegments(lines, { keep });
  }, [lines, placed, composerLine, fullFile]);
  const starts = useMemo(() => changeStarts(lines), [lines]);
  const keyOf = (path: string) => JSON.stringify([diffRangeKey(range), changes?.baseCommitId, targetCommit, path, ignoreWhitespace]);
  const positionKey = diff && !computing ? keyOf(diff.filePath) : null;
  const { cursor, jumpSeq, setCursor, expandedGaps, setExpandedGaps, gapsAt, setGapsAt, rememberScroll } = useDiffPosition(
    positionKey, starts[0] ?? (lines.length ? 0 : null), diffScrollRef, onePage ? (selectedFile?.path ?? "") : null,
  );
  const keepPlace = () => { const back = jumpBack(diffScrollRef.current, selectedFile?.path, lines, cursor); setPendingJump((waiting) => (lines.length ? back : waiting ?? back)); };
  // A file marked Viewed is done with: the next visit starts at the first one that is not.
  useRememberPlace(pr, !selectedFile ? undefined : checkViewed(selectedFile) && viewedCount < allFiles.length ? null : () => ({ range, path: selectedFile.path, jump: pendingJump ?? jumpBack(diffScrollRef.current, selectedFile.path, lines, cursor) }));
  const showNewPush = () => { keepPlace(); data.showNewPush(); if (range.kind === "commit" || range.kind === "iteration") setRange({ kind: "all" }); };
  const current = Math.max(1, starts.filter((start) => start <= (cursor ?? -1)).length);
  const active = cursor == null ? null : lines[cursor];
  const lineNumber = active?.targetLine ?? active?.baseLine;
  const changePosition = starts.length ? { current, total: starts.length, lineNumber } : null;
  const split = prefs.split && selectedFile != null && !["A", "D"].includes(changeLetter(selectedFile.changeType).letter);
  const caret = useDiffCaret(lines, cursor, split, side);
  const selectionRange = !caret.selection && cursor != null && selectionAnchor != null && selectionAnchor !== cursor
    ? { start: Math.min(selectionAnchor, cursor), end: Math.max(selectionAnchor, cursor) } : null;
  const activeSelection = useMemo(() => withoutEmptyEnd(lines, caret.selection ?? textSelection, split), [lines, caret.selection, textSelection, split]);
  const { reset: resetCaret } = caret;

  // Ahead of usePendingDiffJump, whose arrival may open a comment box.
  useLayoutEffect(() => {
    setPanel((open) => (open?.kind === "callers" || open?.kind === "definition" ? null : open));
    setComposerTarget(null); markdownTrigger.current = null; composerPath.current = selectedFile?.path;
    setSelectionAnchor(null);
    setTextSelection(null);
    setSide("right"); resetCaret();
  }, [selectedFile?.path, ignoreWhitespace, range, targetCommit, changes?.baseCommitId, resetCaret]);
  usePendingDiffJump({
    pendingJump,
    setPendingJump,
    selectedPath: selectedFile?.path ?? null,
    ready: Boolean(diff) && !computing, threadsReady: settled && !reviewQuery.isLoading,
    lines, segments, starts, threadsByLine: placed.byLine, setCursor, setExpandedGaps,
    onArrive: (jump, line) => {
      if (jump.kind !== "find" || !jump.keepSelection) { setSelectionAnchor(null); setTextSelection(null); }
      if (jump.kind === "find" && line == null) window.setTimeout(() => showFileTop(diffScrollRef.current, jump.path), 0);
      if ("side" in jump && jump.side) setSide(jump.side);
      if (jump.kind !== "line" || line == null) return;
      if (jump.comment) { markdownTrigger.current = jump.from?.trigger ?? null; setComposerTarget({ kind: "lines", startIndex: jump.from?.startIndex ?? line, endIndex: line, side: jump.side }); }
    },
  });
  useReviewDialogFocus(rootRef, resumeReview, setSubmitting);
  useOpeningFallback(range, changes, data.sinceIsEmpty, setRange);
  useEffect(() => {
    if (selectedFile && (selectedPath ? range.kind === "all" && !allFiles.some(file => file.path === selectedPath) : !settling)) setSelectedPath(selectedFile.path);
  }, [selectedFile, selectedPath, allFiles, range.kind, settling]);
  const holdOpenFile = () => { if (!selectedPath && selectedFile) setSelectedPath(selectedFile.path); }; // The first key or click ends the wait for the marks.
  const revealFile = useRef<((path: string, leave?: boolean) => void) | null>(null);
  const revealSelected = () => { if (selectedFile) revealFile.current?.(selectedFile.path); };
  const general = useGeneralComments(threads, backToReview);
  const fileReturn = useFileReturn(diffScrollRef, prefs.split);
  const openPath = (path: string, leave = false) => {
    general.close(); rememberScroll();
    if (!onePage) fileReturn.remember(positionKey, selectedFile?.path, cursor);
    revealFile.current?.(path, leave);
    setSelectedPath(path);
  };
  const selectFile = (file: PrChangedFile | undefined) => {
    if (!file) return;
    setPendingJump(onePage || file.path === selectedFile?.path ? null : fileReturn.restore(keyOf(file.path), file.path));
    if (!onePage) return openPath(file.path);
    flushSync(() => openPath(file.path, true)); // Scrolled in the same paint: folding the file left moves the page too.
    showFileTop(diffScrollRef.current, file.path);
  };
  const jumpTo = (jump: PendingDiffJump) => {
    // A file outside the current filters is still in the pull request; one outside the range is in all changes.
    const listed = (list = allFiles) => list.some((file) => file.path === jump.path);
    if (changes && !listed() && !listed(data.whole?.files)) return void pushToast("This file is not in the changes of the pull request.", undefined, NOTICE_TOAST_MS);
    if (changes && !listed()) setRange({ kind: "all" });
    setPendingJump(!onePage && jump.path !== selectedFile?.path && jump.align?.startsWith("keep") ? { ...jump, align: "upper" } : jump); // Another file replaces the lines in view: no place to keep.
    openPath(jump.path);
  };
  const canFinish = (range.kind === "all" || range.kind === "since") && allFiles.every((file) => file.path === selectedFile?.path || checkViewed(file));
  const markViewedAndNext = (file: PrChangedFile) => {
    const following = nextUnviewedFile(files, file, checkViewed);
    setViewed([file], true);
    if (following) selectFile(following); else if (canFinish) setSubmitting(true);
  };
  const onGapAction = (id: number, total: number, action: GapAction) => {
    setExpandedGaps((prev) => stepGapExpansion(prev, id, total, action));
    const next = cursorAfterGapAction(cursor, id, total, action);
    if (next !== cursor && next! < lines.length) setCursor(next);
  };
  const stepGap = (at: { id: number; totalRows: number; action: GapAction } | null) => { if (at) { revealSelected(); setCursor(cursor); onGapAction(at.id, at.totalRows, at.action); } };
  function moveCursor(index: number, options?: { keepAnchor?: boolean; align?: DiffScrollAlign; keepCol?: boolean; nextSide?: DiffSide; place?: CaretPlace }) {
    if (index < 0 || index >= lines.length) return;
    const place = options?.place;
    const sameLine = place != null && index === cursor;
    const gap = sameLine && expandedGaps.has(index) ? null : segments.find((segment) => segment.kind === "gap" && segment.rows.includes(lines[index]));
    if (gap?.kind === "gap") onGapAction(gap.id, gap.rows.length, "all");
    if (!options?.keepAnchor) setSelectionAnchor(null);
    setTextSelection(null);
    if (place) caret.place(place.col, place.anchor, place.goal); else if (options?.keepCol) caret.keepForLine(index, options.nextSide); else caret.reset();
    revealSelected();
    if (!sameLine || gap || (diffScrollRef.current && lineFromView(diffScrollRef.current, selectedFile?.path, 1, null, true))) setCursor(index, options?.align ?? "nearest");
  }
  const openScope = () => (onePage ? fileSection(diffScrollRef.current, selectedFile?.path) : diffScrollRef.current);
  const caretMoves = useCaretMoves({ lines, cursor, split, side, setSide, caret, textSelection, selectedRows: selectionAnchor,
    moveTo: (line, place) => moveCursor(line, { place }), extendRows: (line) => moveCursor(line, { keepAnchor: true, keepCol: true }) });
  const closeComposer = () => {
    setComposerTarget(null); setSelectionAnchor(null); setTextSelection(null); caret.clearAnchor();
    const trigger = markdownTrigger.current; markdownTrigger.current = null;
    if (trigger?.isConnected) trigger.focus(); else backToReview();
  };
  const search = usePrDiffSearch(lines, selectedFile?.path ?? null, (index) => moveCursor(index, { align: "upper" }), backToReview);
  useRevealHit(diffScrollRef, search.activeHit, cursor);
  const { moveChange, moveThread, nextActiveComment } = buildDiffSteppers({
    files, allFiles, allRangeFiles: data.whole?.files, selectedFile, starts, cursor, lines, side: prefs.split ? side : null, threadsByLine: placed.byLine, threads,
    shownThread: (thread) => isThreadShown(thread, fileFilter.comments), waiting: !!selectedFile && !diffError && (waitingForFile || pendingJump?.path === selectedFile.path),
    onJumpInFile: (index, align) => moveCursor(index, { align }),
    onJumpOtherFile: jumpTo,
  });
  const codeSearch = useCodeSearch({ panel, setPanel, files, allFiles, corpus, onJump: jumpTo });
  useRevealComposer(diffScrollRef, composerTarget);
  const closePanel = () => { setPanel(null); backToReview(); };
  const escape = useLayeredEscape(general.open ? general.exit : composerTarget ? closeComposer : panel ? closePanel : search.open ? search.closeBar : null, onClose);
  const openSymbols = (kind: "callers" | "definition") => {
    const found = symbolsToLookUp(kind, activeLineText(active ?? undefined, split, side), cursor, openScope(), caret.caretCol);
    if (found) setPanel({ kind, ...found, path: selectedFile?.path });
  };
  const openComposer = () => { if ((svgDataUrls != null)) return; revealSelected();
    if (activeSelection) setComposerTarget({ kind: "lines", ...activeSelection });
    else if (cursor != null) setComposerTarget({ kind: "lines", startIndex: selectionAnchor ?? cursor, endIndex: cursor, side: split ? side : "right" });
  };
  const counterpart = selectedFile ? testCounterpart(allFiles, selectedFile.path) : null;
  const markdown = !!selectedFile && isMarkdown(selectedFile.path);
  const pending = comments.notes.pending;
  const tools = reviewTools({
    panel, setPanel,
    counts: { later: comments.notes.later.length },
    canMark: cursor != null, markdown, counterpart, newPush: data.newPush, canStep: commits.length > 1,
    toggleLater: () => { if (selectedFile && cursor != null) comments.toggleLater(selectedFile.path, lines, cursor, split ? side : "right"); },
    openHistory: () => {
      // A removed line is traced in the old file, the others in the new one.
      const old = active?.kind === "del" || (split && side === "left" && active?.baseLine != null);
      const line = old ? active?.baseLine : active?.targetLine;
      const commitId = old ? changes?.baseCommitId : targetCommit;
      if (!selectedFile || !active || line == null || !commitId) return;
      setPanel({ kind: "history", target: { path: old ? (selectedFile.originalPath ?? selectedFile.path) : selectedFile.path, commitId, line, text: active.text } });
    },
    openDefinition: () => openSymbols("definition"),
    openCallers: () => openSymbols("callers"),
    openCounterpart: () => selectFile(counterpart ?? undefined),
    askAgent: () => {
      if (!selectedFile || cursor == null) return;
      const [from, to] = activeSelection ? [activeSelection.startIndex, activeSelection.endIndex] : [selectionAnchor ?? cursor, cursor];
      askAgentAbout(pr, selectedFile.path, lines.slice(Math.min(from, to), Math.max(from, to) + 1));
    },
    toggleRendered: () => setPref("renderedMarkdown", (value) => !value),
    toggleAllFiles: () => setPref("allFiles", (value) => !value),
    toggleFoldComments: () => setPref("foldComments", (value) => !value),
    toggleClosed: () => setPref("comments", (value) => (value === "all" || value === "resolved" ? "active" : "all")), togglePrComments: () => setPanel((current) => (current?.kind === "prComments" ? null : { kind: "prComments" })),
    showNewPush, toggleVotes: reviewQuery.data ? () => setVotesOpen((open) => !open) : null,
    stepCommit: (direction) => setRange((now) => stepCommit(commits, now, direction) ?? now),
  });
  const fileUrl = selectedFile ? fileWebUrl(pr.webUrl, selectedFile.path) : null;
  const selectFilter = () => { filterInputRef.current?.focus(); filterInputRef.current?.select(); };
  const link = useCopyDiffLink({ fileUrl, lines, cursor: markdown && prefs.renderedMarkdown ? null : cursor, anchor: selectionAnchor, textSelection: activeSelection });
  const cursorThread = cursor != null ? pickLineThread(placed.byLine.get(cursor)) : null;
  const onKeyDown = usePrDiffKeyboard({
    files, selectedFile, isViewed: checkViewed, selectFile, toggleViewed, markViewedAndNext,
    cursor, lineCount: lines.length, starts, moveCursor: (index) => moveCursor(index), stepLine: (index) => moveCursor(index, { keepCol: true }), ...caretMoves,
    extendPage: (move) => { if (move === "start" || move === "end") caretMoves.extendToFileEdge(move); else pageDiff(diffScrollRef.current, move, selectedFile?.path, caretMoves.extendToLine, () => {}, () => {}); },
    copySelection: () => { if (!caret.selection) return false; void navigator.clipboard?.writeText(readSelectionText(lines, caret.selection, split)); return true; },
    openComposer, copyLink: link.copy, pageDiff: (move) => pageDiff(diffScrollRef.current, move, selectedFile?.path, moveCursor, (jump) => { if (!composerTarget) jumpTo(jump); }, (path) => { if (!composerTarget) setSelectedPath(path); }),
    openFileComposer: () => { if (!selectedFile) return; revealSelected(); setComposerTarget({ kind: "file" }); },
    replyToThread: () => { if ((svgDataUrls != null) || !cursorThread) return; revealSelected(); requestReply(cursorThread); },
    toggleResolveThread: () => { if ((svgDataUrls != null) || !cursorThread) return; revealSelected(); toggleThreadStatus(cursorThread); },
    expandGapNearCursor: () => stepGap(nearestGapToExpand(lines, segments, expandedGaps, cursor)), collapseGaps: () => stepGap(nearestExpandedGapToFold(lines, segments, expandedGaps, cursor)),
    openSearch: () => search.openBar(window.getSelection()?.toString().trim() || (caret.selection ? readSelectionText(lines, caret.selection, split) : "")),
    openGlobalSearch: () => codeSearch.open(), stepCodeHit: codeSearch.step,
    toggleUnviewed: () => setFileFilter({ ...fileFilter, status: fileFilter.status === "Unviewed" ? "All" : "Unviewed" }), toggleNew: () => setFileFilter({ ...fileFilter, newOnly: !fileFilter.newOnly }),
    openInBrowser: () => { const url = fileUrl ?? pr.webUrl; if (url) void openExternalUrl(url); },
    toggleWhitespace: () => setPref("ignoreWhitespace", (value) => (value === false ? true : value === true ? "all" : false)),
    toggleFullFile: () => setPref("fullFile", (value) => !value), toggleSplit: () => setPref("split", (value) => !value),
    setSide: split ? (to) => { setSide(to); const at = lineOnSide(lines, cursor ?? -1, to); if (at !== cursor && selectionAnchor == null && !activeSelection) moveCursor(at, { keepCol: true, nextSide: to }); else if (cursor != null) caret.keepForLine(cursor, to, selectionAnchor != null || activeSelection != null); } : undefined,
    lineStep: split ? (direction) => splitLineStep({ lines, cursor: caretMoves.lineFrom(direction), side, setSide }, direction) : undefined,
    stepAway: (direction, next) => arrowStep({ pane: diffScrollRef.current, onePage, files, file: selectedFile, lines: instead ? [] : lines, segments: instead ? [] : segments, gapsAt, cursor, side: prefs.split ? side : null, waiting: pendingJump != null || waitingForFile, writing: composerTarget != null, stepLine: (index) => moveCursor(index, { keepCol: true }), jumpTo }, direction, next),
    toggleFileList: () => setPref("fileListHidden", (value) => !value),
    moveChange, moveThread, focusFilter: () => { if (!prefs.fileListHidden) return selectFilter(); setPref("fileListHidden", false); window.setTimeout(selectFilter, 0); },
    openQuickOpen: setQuickOpen,
    submitReview: () => setSubmitting(true),
    toolKey: (key, alt) => toolForKey(tools, key, alt),
    close: escape.press, toggleClosedAtCursor: () => { if (cursor != null) closed.toggle(cursor); },
  });
  const activeComments = useMemo(() => activeCommentCounter(threads), [threads]);
  const unavailable = diff?.targetUnavailableReason ?? diff?.baseUnavailableReason ?? null;
  const composerElement = // Not for the file just moved to: a box drawn there before the target is cleared takes the focus.
    composerTarget && selectedFile && selectedFile.path === composerPath.current && diff ? (
      <ReviewComposer
        pr={pr} file={selectedFile} diff={diff} lines={lines} target={composerTarget} actions={actions} comments={comments}
        mentionSearch={mentionSearch} imageTarget={imageTarget} onClose={closeComposer}
        onSubmitted={(movedOn) => { if (openTarget.current === composerTarget) { if (movedOn) setComposerTarget(null); else closeComposer(); } }}
      />
    ) : null;

  const onPickLine = (index: number, comment: boolean, extend?: boolean, picked: DiffSide = "right") => {
    caret.markPicked(index, cursor); setSide(picked);
    const anchor = extend ? (selectionAnchor ?? cursor ?? index) : null;
    setSelectionAnchor(anchor); setTextSelection(null); setCursor(index);
    if (comment) setComposerTarget({ kind: "lines", startIndex: anchor ?? index, endIndex: index, side: picked });
  };

  const instead = insteadOfLines({
    pr, changes, file: selectedFile, diff, computing, fileUrl, stats, svgDataUrls,
    error: data.changesError ?? diffError, rendered: prefs.renderedMarkdown, split: prefs.split,
    markdown: { lines, cursor, placed, renderThread, target: composerTarget, composer: composerElement,
      onOpen: (target, trigger) => { markdownTrigger.current = trigger; setComposerTarget(target); } },
  });
  const fileComposer = composerTarget?.kind === "file" ? composerElement : null;
  const notices = instead ?? <FileNotices file={selectedFile} diff={diff} stats={stats} unplaced={placed.unplaced} renderThread={renderThread} composer={fileComposer} />;
  const view: Parameters<typeof PrDiffFileView>[0] = {
    lines, segments, expandedGaps, cursor, caretCol: caret.caretCol, caretMoveSeq: caret.moveSeq, keyboardSelection: caret.selection, jumpSeq, selectionRange, side, split, language, onPickLine, renderThread,
    composerLine, coloring, dimmed, onGapAction,
    searchMatches: search.byLine, activeSearchHit: search.activeHit, searchScope: search.scope, threadHighlights: highlights,
    composing: composerTarget?.kind === "lines" ? composerTarget : null,
    onCallers: (name) => setPanel({ kind: "callers", name, names: [...new Set([name, ...symbols(active?.text ?? "").map(([found]) => found)])] }),
    threadsByLine: placed.byLine, closed,
    composer: composerTarget?.kind === "lines" ? composerElement : null, wrap: prefs.wrapLines,
    splitRatio: prefs.splitRatio, codeFontSize: prefs.codeFontSize, codeLineHeight: prefs.codeLineHeight,
    onSplitRatio: (ratio) => setPref("splitRatio", ratio), scrollContainerRef: diffScrollRef,
  };
  const showsCode = !instead && !onePage;
  const pageFiles = selectedFile && !files.includes(selectedFile) ? [...files, selectedFile] : files; // A jump can lead outside the filter.
  const unresolvedCount = useMemo(() => threads.filter((t) => t.filePath && isThreadShown(t, "active")).length, [threads]);
  return (
    <div
      ref={rootRef}
      role="dialog" data-diff-review
      onKeyDownCapture={holdOpenFile} onPointerDownCapture={holdOpenFile}
      aria-modal="true"
      aria-label={`Review files of pull request ${pr.pullRequestId}`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (diffZoom.handleKeyDown(event) || general.shortcut(event, (!general.open && (!!composerTarget || !!panel || search.open)) || quickOpen != null || submitting)) return;
        if ((general.open && event.key !== "Escape") || escape.ignore(event)) return;
        if (event.key === "F12" && !composerTarget && quickOpen == null && !(event.target as HTMLElement).closest("input,textarea,[contenteditable=true]")) {
          event.preventDefault();
          event.stopPropagation();
          openSymbols(event.shiftKey ? "callers" : "definition");
        } else onKeyDown(event);
      }}
      className="fixed inset-0 z-40 flex flex-col bg-background text-foreground outline-none"
    >
      <PrDiffHeader
        pr={pr} review={reviewQuery.data} votes={<PrDiffVotes pr={pr} reviewers={reviewQuery.data?.reviewers} open={votesOpen} onOpenChange={setVotesOpen} onReturnFocus={backToReview} />}
        pendingCount={pending.length} hasOverlay={Boolean(composerTarget || panel || search.open)} onSubmitReview={() => setSubmitting(true)} onClose={onClose}
      >
        <PrDiffToolbar
          prefs={prefs} setPref={setPref} asUnified={asUnified}
          rangeSlot={<PrDiffRangeSelect range={range} iterations={iterations} commits={commits} previousCommit={previousCommit} onChange={setRange} />}
          since={sinceToggle(range, previousCommit, sincePaths.size, setRange)}
          closedCount={threads.filter((thread) => thread.filePath && isThreadShown(thread, "resolved")).length}
          viewedCount={viewedCount} fileCount={allFiles.length}
          actionError={comments.notes.saveFailed ? "Notes could not be saved on this computer." : (comments.writeError ?? actions.actionError ?? null)}
          toolsSlot={<ReviewToolsMenu tools={tools.filter((tool) => tool.group)} onClosed={backToReview} />}
        />
      </PrDiffHeader>
      {data.newPush ? <NewPushNotice onShow={() => { showNewPush(); backToReview(); }} /> : null}
      <div className="flex min-h-0 flex-1 p-2">
        <PrDiffFileSidebar
          hidden={prefs.fileListHidden && !general.open} width={listWidth} maxWidth={listMax}
          onResize={(width) => setPref("fileListWidth", width)}
          fileFilter={fileFilter} onFilterChange={(filter) => { holdOpenFile(); setFileFilter(filter); }}
          filterInputRef={filterInputRef}
          listedCount={files.length} totalCount={allFiles.length}
          onFilterSubmit={(path) => { selectFile(files.find((file) => file.path === path)); backToReview(); }}
          onSearchCode={codeSearch.open}
          searchHits={codeSearch.perFile} stats={corpus.stats}
          onFilterLeave={backToReview}
          hasPreviousReview={!!previousCommit} newUnavailable={data.newUnavailable}
          tree={tree} onGeneral={general.show} generalOpen={general.open} generalCount={reviewQuery.data ? general.items.length : undefined}
          selectedPath={general.open ? null : selectedFile?.path ?? null}
          isViewed={checkViewed}
          isNew={data.isNew}
          commentCount={activeComments}
          collapsedFolders={collapsedFolders}
          onToggleFolder={toggleFolder}
          onSelect={selectFile}
          onToggleViewed={toggleViewed}
          onSetViewed={setViewed}
        />
        <div className="relative flex min-w-0 flex-1">{general.open ? <GeneralComments pr={pr} review={reviewQuery.data} items={general.items} render={(thread, back) => drawThread(thread, undefined, back)} pending={reviewQuery.isPending} failed={reviewQuery.isError} /> : null}
        <section aria-label="Diff" className={`${general.open ? "invisible" : ""} flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane`}>
          {selectedFile ? (
            <PrDiffFileHeader
              file={selectedFile}
              stats={diff && !unavailable && !computing ? stats : null}
              viewed={checkViewed(selectedFile)}
              onToggleViewed={() => toggleViewed(selectedFile)}
              nextAction={!onePage ? {
                files, isViewed: checkViewed, canFinish, waiting: waitingForFile,
                onNext: () => { markViewedAndNext(selectedFile); if (!canFinish) backToReview(); },
              } : null}
              fileUrl={fileUrl} link={link}
              listHidden={prefs.fileListHidden}
              changePosition={changePosition}
              titleBelow={onePage} onMenuClosed={backToReview}
              onToggleList={() => setPref("fileListHidden", (value) => !value)}
              onCommentFile={() => { revealSelected(); setComposerTarget({ kind: "file" }); }}
              onCommentSelection={activeSelection ? openComposer : undefined}
              onOpenSearch={search.openBar}
              onOpenGlobalSearch={() => codeSearch.open()}
              counterpart={counterpart}
              onOpenCounterpart={() => selectFile(counterpart ?? undefined)}
              rendered={markdown ? prefs.renderedMarkdown : null} onToggleRendered={() => setPref("renderedMarkdown", (value) => !value)}
              svgMode={selectedFile && isSvgFilePath(selectedFile.path) && !unavailable ? svgMode : null} onSvgModeChange={(mode) => { setSvgMode(mode); if (mode === "image") { setSelectionAnchor(null); setTextSelection(null); setComposerTarget((open) => (open?.kind === "file" ? open : null)); } }}
            />
          ) : null}
          {search.open ? (
            <PrDiffSearchBar
              inputRef={search.inputRef} query={search.query} caseSensitive={search.caseSensitive}
              matchIndex={search.matchIndex} matchCount={search.matchCount}
              scope={search.scope} onScopeChange={search.setScope}
              onQueryChange={search.setQueryAndJump} onToggleCase={search.toggleCase}
              onStep={search.step} onClose={search.closeBar}
              wholeWord={search.wholeWord} regex={search.regex}
              onToggleWholeWord={search.toggleWholeWord} onToggleRegex={search.toggleRegex}
              onSearchAll={(query) => {
                search.closeBar(true);
                codeSearch.open(query, { caseSensitive: search.caseSensitive, wholeWord: search.wholeWord, regex: search.regex });
              }}
            />
          ) : null}
          <div className="flex min-h-0 flex-1">
            <div className="relative flex min-h-0 min-w-0 flex-1">
              {showsCode ? (
                <PrDiffStickyScope lines={lines} language={language} scrollContainerRef={diffScrollRef} onJump={(index) => moveCursor(index, { align: "upper" })} />
              ) : null}
              <div ref={diffScrollRef} data-diff-scroll style={prefs.zoom === 1 ? undefined : { zoom: prefs.zoom }} onMouseDownCapture={keepSelectionOnSide} onMouseDown={(event) => caretMoves.beforeShiftClick(event, openScope())} onMouseUp={(event) => { trimDoubleClickSpace(event.detail); const scope = openScope(); const sel = readCodeSelection(scope); setTextSelection(sel); if (sel) setSelectionAnchor(null); caret.syncFromClick(scope, sel != null, cursor); }} className="min-h-0 min-w-0 flex-1 overflow-auto [container-type:inline-size]">
                <div data-diff-slack aria-hidden="true" />{onePage && changes && files.length > 0 ? (
                  <PrDiffAllFiles revealRef={revealFile}
                    pr={pr} changes={changes} latest={latest} threads={threads} notes={comments.visible} commentFilter={fileFilter.comments} openedClosed={openedClosed}
                    ignoreWhitespace={ignoreWhitespace} renderedMarkdown={prefs.renderedMarkdown} svgAsImage={svgMode === "image"} split={prefs.split} wrap={prefs.wrapLines} splitRatio={prefs.splitRatio} codeFontSize={prefs.codeFontSize} codeLineHeight={prefs.codeLineHeight} scrollRef={diffScrollRef}
                    renderThread={comments.renderThread} extras={lineMarks}
                    files={pageFiles} stats={corpus.stats} isViewed={checkViewed} onToggleViewed={toggleViewed} onSelect={selectFile}
                    onVisibleFile={(path) => { if (!composerTarget) setSelectedPath(path); }} onFoldLive={() => { if (!composerTarget) return; setComposerTarget(null); setSelectionAnchor(null); setTextSelection(null); }}
                    gapsOf={(path) => gapsAt(keyOf(path))} onGaps={(path, change) => setGapsAt(keyOf(path), change)}
                    live={selectedFile ? { path: selectedFile.path, loading: waitingForFile, notices, view: instead ? null : view } : null}
                    onActivate={(path, line, at, comment, from) => jumpTo({ kind: "line", path, line, from, align: "nearest", side: at, comment })}
                    onCallers={(path, name) => { setSelectedPath(path); window.setTimeout(() => setPanel({ kind: "callers", name, names: [name] }), 0); }}
                  />
                ) : (
                  <>{notices}{instead ? null : <PrDiffFileView {...view} />}</>
                )}
              </div>
            </div>
            {showsCode ? (
              <PrDiffOverview lines={lines} split={split} scrollRef={diffScrollRef} threadLines={[...placed.byLine.keys()]} cursor={cursor} onJump={(index) => moveCursor(index, { align: "upper" })} />
            ) : null}
          </div>
        </section></div>
        <ReviewPanels origin={selectedFile ? { path: selectedFile.path, index: cursor ?? 0 } : undefined} focusReview={backToReview}
          panel={panel} setPanel={setPanel} onClose={closePanel} pr={pr} files={files} allFiles={allFiles} codeSearch={codeSearch} corpus={corpus} threads={threads} iterations={iterations}
          changes={changes} latest={latest} notes={comments.notes} repeated={repeated} dimmed={dimRepeats} onDimmed={setDimRepeats}
          onJump={jumpTo} onToggleResolved={toggleThreadStatus} onSetStatus={setThreadStatus} prComments={{ review: reviewQuery.data, actions, mentionSearch, imageTarget, renderThread: (thread, back) => drawThread(thread, undefined, back) }}
          onReveal={(thread) => { if (!isThreadShown(thread, fileFilter.comments)) setPref("comments", "all"); }}
        />
        <ReviewAgentPanel />
      </div>
      {escape.hint}
      {general.open ? <footer className="px-3 py-1 text-xs text-muted-foreground">Alt+O / Esc · Back to diff</footer> : <PrDiffShortcutBar showHints={prefs.keyHints} unresolved={unresolvedCount}
        onNextUnresolved={() => { if (!["all", "active"].includes(prefs.comments)) setPref("comments", "all"); nextActiveComment(); backToReview(); }}
      />}
      {quickOpen != null ? (
        <ReviewQuickOpen
          initialQuery={quickOpen} organizationId={pr.organizationId}
          files={allFiles} threads={threads} lines={lines} recent={recent}
          facts={(file) => ({ viewed: checkViewed(file), comments: activeComments(file), stats: corpus.stats.get(file.path) })}
          selectFile={selectFile} jumpTo={jumpTo} showLine={(index) => moveCursor(index, { align: "upper" })} searchCode={codeSearch.open}
          showThread={(thread) => { if (!isThreadShown(thread, fileFilter.comments)) setPref("comments", "all"); }}
          onClose={() => { setQuickOpen(null); backToReview(); }} onDismiss={() => setQuickOpen(null)}
        />
      ) : null}
      {submitting ? (
        <SubmitReviewDialog
          pr={pr} pending={pending} currentVote={myVoteLabel(pr, reviewQuery.data)} actions={actions} nextPr={nextPr} onSubmitAndNext={onOpenNext} onSent={onSent}
          unviewed={settling ? undefined : allFiles.filter((file) => !checkViewed(file)).map((file) => file.path)} fileCount={allFiles.length} newPush={data.newPush ? { files: data.newPushFiles, onShow: () => { setSubmitting(false); showNewPush(); backToReview(); } } : null}
          onPosted={(note) => comments.notes.removePending(note.id)}
          onRemove={(note) => comments.notes.removePending(note.id)}
          onClose={() => { setSubmitting(false); backToReview(); }}
        />
      ) : null}
    </div>
  );
}
