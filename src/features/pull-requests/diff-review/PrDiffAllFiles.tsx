import { zoomOf } from "./diffWindow";
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { type PrChangedFile, type PrThread, type PullRequestChanges, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { useLatestRef } from "@/lib/useLatestRef";
import { useStableHandlers } from "@/lib/useStableHandlers";
import { buildSegments, type DiffLine, type DiffStats, type WhitespaceMode } from "./diffModel";
import { hasSelection } from "./diffWindow";
import { fileDiffQuery } from "./fileDiffQuery";
import { changeLetter, isGenerated } from "./fileTree";
import type { CommentFilter } from "./fileFilter";
import { FileNotices, getSvgDataUrls, insteadOfLines } from "./FileNotices";
import { fileWebUrl } from "./openPrDiffReview";
import type { CommentStart } from "./useDiffPosition";
import { PrDiffFileView } from "./PrDiffFileView";
import { stepGapExpansion, type RevealedLines } from "./PrDiffGapBar";
import { TailTruncate } from "./PrDiffToolbar";
import type { ReviewNote } from "./reviewNotes";
import type { DiffSide } from "./threadPlacement";
import { useDiffModel } from "./useDiffModel";
import { useFileThreads, type OpenedClosed } from "./useFileThreads";
import { sectionBelow, useHoldPlace } from "./useHoldPlace";

type FileViewProps = Parameters<typeof PrDiffFileView>[0];
/** The file with the cursor: everything above its lines, and the lines with their full set of handlers. */
export type LiveFile = { path: string; loading: boolean; notices: ReactNode; view: FileViewProps | null };
export type RenderFileThread = (thread: PrThread, lines: DiffLine[], notes: ReadonlyMap<number, ReviewNote>) => ReactNode;

type Shared = {
  pr: ReviewPullRequestSummary;
  changes: PullRequestChanges;
  latest: PullRequestChanges | undefined;
  threads: PrThread[];
  notes: ReviewNote[];
  commentFilter: CommentFilter;
  openedClosed: OpenedClosed;
  ignoreWhitespace: WhitespaceMode;
  /** Markdown as it reads and SVG as a picture, in every file and not only the live one. */
  renderedMarkdown: boolean;
  svgAsImage: boolean;
  split: boolean;
  wrap: boolean;
  splitRatio: number;
  codeFontSize?: number;
  codeLineHeight?: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  renderThread: RenderFileThread;
  /** Moves the cursor to a line of another file; `comment` opens the comment box on it, or on the lines since `from`. */
  onActivate: (path: string, line: number, side: DiffSide, comment: boolean, from?: CommentStart) => void;
  onCallers: (path: string, name: string) => void;
  /** Makes a file the live one without scrolling. */
  onVisibleFile: (path: string) => void;
  onGaps: (path: string, change: (gaps: RevealedLines) => RevealedLines) => void;
  extras: (path: string, lines: DiffLine[]) => Pick<FileViewProps, "dimmed">;
};

/**
 * Files are drawn this close to the visible part, and taken out again beyond the second distance.
 * In percent of the pane's height: Page Down on a 4K screen goes further than on a small one.
 */
const DRAW_MARGIN = 200;
const DROP_MARGIN = 500;

/**
 * Whether the element is near the visible part of the scroll area. Once it has
 * been left far behind, `height` is the space to keep for it. It stays near
 * while `keep` is set, or the focus or selected code is in it.
 */
function useNear(ref: RefObject<HTMLElement | null>, scrollRef: RefObject<HTMLElement | null>, keep: boolean) {
  const kept = useLatestRef(keep);
  const [state, setState] = useState<{ near: boolean; height: number | null }>({ near: typeof IntersectionObserver === "undefined", height: null });
  useEffect(() => {
    const el = ref.current;
    if (typeof IntersectionObserver === "undefined" || !el) return;
    const watch = (margin: number, onChange: (inside: boolean) => void) => {
      const observer = new IntersectionObserver((entries) => onChange(entries[entries.length - 1].isIntersecting), {
        root: scrollRef.current,
        rootMargin: `${margin}% 0px`,
      });
      observer.observe(el);
      return observer;
    };
    const observers = [
      watch(DRAW_MARGIN, (inside) => { if (inside) setState((now) => (now.near ? now : { ...now, near: true })); }),
      watch(DROP_MARGIN, (inside) => {
        if (inside || kept.current || el.contains(document.activeElement) || hasSelection(el)) return;
        const height = el.offsetHeight;
        setState((now) => (now.near ? { near: false, height } : now));
      }),
    ];
    return () => observers.forEach((observer) => observer.disconnect());
  }, [ref, scrollRef, kept]);
  return state;
}

/** How long after a wheel turn or Page Down the view still glides. */
const HAND_SCROLL_MS = 400;

/** Memoized: the cursor moving in the live file must not redraw the lines of the others. */
const FileBody = memo(function FileBody({ file, live, height, gaps, ...shared }: Shared & {
  file: PrChangedFile;
  live: LiveFile | null;
  height: number;
  gaps: RevealedLines;
}) {
  const { pr, changes, latest, ignoreWhitespace, scrollRef, renderThread, onActivate, onCallers } = shared;
  const ref = useRef<HTMLDivElement>(null);
  // Cards keep replies being written and what was folded or opened by hand.
  const hasComments = [...shared.threads, ...shared.notes].some((comment) => comment.filePath === file.path);
  const seen = useNear(ref, scrollRef, hasComments);
  const near = seen.near || live != null;
  const left = useRef(0);
  const restoreLeft = useCallback((el: HTMLDivElement | null) => { if (el) el.scrollLeft = left.current; }, []);
  const query = useQuery({ ...fileDiffQuery(pr, changes, file), enabled: near });
  // The live file is compared and colored by the review itself.
  const { lines, stats, coloring, language, computing } = useDiffModel(live || !near ? undefined : query.data, ignoreWhitespace, true);
  const { placed, highlights, noteById, closed } = useFileThreads({
    pr, file, diff: query.data, lines, shown: changes, latest, threads: shared.threads, notes: shared.notes, filter: shared.commentFilter, openedClosed: shared.openedClosed,
  });
  const segments = useMemo(() => buildSegments(lines, { keep: new Set(placed.byLine.keys()) }), [lines, placed]);
  const draw = useCallback((thread: PrThread) => renderThread(thread, lines, noteById), [renderThread, lines, noteById]);

  const loading = live ? live.loading : !query.isError && (!query.data || computing);
  const svgDataUrls = useMemo(() => getSvgDataUrls(file, query.data, shared.svgAsImage), [file, query.data, shared.svgAsImage]);
  // Drawn as in the live file: with anything more or less above its lines, a
  // file would change its height, and the page jerk, each time the reader scrolls into it or out of it.
  const fileUrl = fileWebUrl(pr.webUrl, file.path);
  const instead = live || loading ? null : insteadOfLines({
    pr, changes, file, diff: query.data, computing, error: query.error, fileUrl, stats, svgDataUrls, passive: true,
    rendered: shared.renderedMarkdown, split: shared.split,
    markdown: { lines, cursor: null, placed, renderThread: draw, target: null, composer: null,
      onOpen: ({ startIndex, endIndex, side = "right" }, trigger) => onActivate(file.path, endIndex, side, true, { startIndex, trigger }) },
  });
  const notices = loading ? null : live ? live.notices
    : instead ?? <FileNotices file={file} diff={query.data} stats={stats} composer={null} unplaced={placed.unplaced} renderThread={draw} />;
  const passive: FileViewProps | null =
    loading || instead || lines.length === 0
      ? null
      : {
          lines,
          segments,
          expandedGaps: gaps,
          onGapAction: (id, total, action) => shared.onGaps(file.path, (current) => stepGapExpansion(current, id, total, action)),
          cursor: null,
          threadHighlights: highlights,
          onCallers: (name) => onCallers(file.path, name),
          onPickLine: (index, comment, _extend, side = "right") => onActivate(file.path, index, side, comment),
          threadsByLine: placed.byLine,
          closed,
          renderThread: draw,
          composerLine: null,
          composer: null,
          split: shared.split && !["A", "D"].includes(changeLetter(file.changeType).letter),
          wrap: shared.wrap,
          coloring,
          language,
          splitRatio: shared.splitRatio,
          codeFontSize: shared.codeFontSize,
          codeLineHeight: shared.codeLineHeight,
          scrollContainerRef: scrollRef,
          ...shared.extras(file.path, lines),
        };
  const view = live ? live.view : passive;
  if (!near) return <div ref={ref} data-diff-undrawn style={{ height: seen.height ?? height }} aria-hidden="true" />;
  return (
    <div ref={ref}>
      {/* A picture or rendered Markdown has no lines to click on; what can be clicked in it does its own thing. */}
      <div onClick={instead ? (event) => { if (!hasSelection(event.currentTarget) && !(event.target as Element).closest("a,button,input,label")) shared.onVisibleFile(file.path); } : undefined}>{notices}</div>
      {loading ? <p data-diff-undrawn className="p-3 text-sm text-muted-foreground" style={{ minHeight: height }}>Loading…</p> : null}
      {/* The same element with and without the cursor, so a click does not rebuild the lines under it. */}
      <div ref={restoreLeft} onScroll={(event) => { left.current = event.currentTarget.scrollLeft; }} className={view?.split || view?.wrap ? "" : "overflow-x-auto"}>{view ? <PrDiffFileView {...view} /> : null}</div>
    </div>
  );
});

/** Memoized: moving into another file redraws only the headers of the file left and the one entered. */
const SectionHeader = memo(function SectionHeader({ file, closed, live, viewed, counts, onFold, onSelect, onToggleViewed }: {
  file: PrChangedFile;
  closed: boolean;
  live: boolean;
  viewed: boolean;
  counts: DiffStats | undefined;
  onFold: (path: string, closed: boolean) => void;
  onSelect: (file: PrChangedFile) => void;
  onToggleViewed: (file: PrChangedFile) => void;
}) {
  const change = changeLetter(file.changeType);
  const Chevron = closed ? ChevronRight : ChevronDown;
  return (
    <div className={`sticky left-0 top-0 z-20 flex h-8 items-center gap-2 border-b border-border px-2 text-sm ${live ? "bg-accent shadow-[inset_3px_0_0_hsl(var(--primary))]" : "bg-muted"}`}>
      <button
        type="button"
        aria-expanded={!closed}
        aria-label={`${closed ? "Show" : "Fold"} ${file.path}`}
        onClick={() => onFold(file.path, !closed)}
        className="rounded p-0.5 text-muted-foreground hover:bg-card hover:text-foreground"
      >
        <Chevron className="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" tabIndex={-1} onClick={() => onSelect(file)} className="flex min-w-0 text-left">
        <TailTruncate text={file.path} className="font-code font-medium" />
      </button>
      <span className="shrink-0 text-2xs text-muted-foreground">{change.label}</span>
      {counts ? (
        <span className="shrink-0 text-xs tabular-nums">
          <span className="text-success">+{counts.added}</span> <span className="text-destructive">−{counts.removed}</span>
        </span>
      ) : null}
      <span className="flex-1" />
      <label className="flex shrink-0 items-center gap-1.5 text-xs">
        <input type="checkbox" tabIndex={-1} checked={viewed} onChange={() => onToggleViewed(file)} />
        Viewed
      </label>
    </div>
  );
});

/**
 * Every changed file one under another. One file is live: it has the cursor
 * and answers the keys exactly as in the single-file view. Clicking a line
 * elsewhere, or scrolling there, makes that file the live one.
 */
export function PrDiffAllFiles({
  revealRef,
  files,
  live,
  stats,
  isViewed,
  onToggleViewed,
  onSelect,
  onFoldLive,
  gapsOf,
  ...rest
}: Shared & {
  /** Opens the file; `leave` folds the viewed files left open again, for a move that scrolls to the file anyway. */
  revealRef: RefObject<((path: string, leave?: boolean) => void) | null>;
  files: PrChangedFile[];
  live: LiveFile | null;
  stats: ReadonlyMap<string, DiffStats>;
  isViewed: (file: PrChangedFile) => boolean;
  onToggleViewed: (file: PrChangedFile) => void;
  onSelect: (file: PrChangedFile) => void;
  /** The live file was folded, which hides its comment box. */
  onFoldLive: () => void;
  /** The unchanged lines opened in a file; the review keeps them, so they stay open when the cursor moves in or out. */
  gapsOf: (path: string) => RevealedLines;
}) {
  const { onActivate, onCallers, onGaps, onVisibleFile } = rest;
  const handlers = useStableHandlers({ onActivate, onCallers, onGaps, onVisibleFile });
  const onHeader = useStableHandlers({ onSelect, onToggleViewed });
  const [opened, setOpened] = rest.openedClosed;
  const openedClosed = useMemo<OpenedClosed>(() => [opened, setOpened], [opened, setOpened]);
  const shared = { ...rest, ...handlers, openedClosed };
  // Viewed and generated files start folded; opening one by hand wins over that.
  const [folded, setFolded] = useState<ReadonlyMap<string, boolean>>(new Map());
  const startsFolded = (file: PrChangedFile) => isViewed(file) || isGenerated(file.path);
  // Files that stay open though viewed or generated: the ones navigated to, and
  // the one marked as viewed while it was read. Merely scrolling into a file or
  // out of it must not open or fold it, or the page jumps by the file's height.
  const [entered, setEntered] = useState<ReadonlySet<string>>(() => new Set(live ? [live.path] : []));
  const liveFile = files.find((file) => file.path === live?.path);
  const reading = liveFile && !startsFolded(liveFile) ? liveFile.path : null;
  const [lastReading, setLastReading] = useState(reading);
  // While rendering, not in an effect: folded even for a moment, the file would lose its rows and the page its place.
  if (reading !== lastReading) {
    setLastReading(reading);
    if (lastReading && !reading && lastReading === live?.path) setEntered((current) => new Set(current).add(lastReading));
  }
  // Left again and still to be reviewed: marking it as viewed later folds it like any other.
  const left = files.filter((file) => entered.has(file.path) && file.path !== live?.path && !startsFolded(file));
  if (left.length) setEntered((current) => new Set([...current].filter((path) => !left.some((file) => file.path === path))));
  // Explicit navigation reveals the destination. Scrolling past a folded file leaves it alone.
  useImperativeHandle(revealRef, () => (path: string, leave = false) => {
    setFolded(current => current.get(path) ? new Map(current).set(path, false) : current);
    setEntered((current) => (leave ? new Set([path]) : current.has(path) ? current : new Set(current).add(path)));
  }, []);
  const { scrollRef } = shared;
  const pageRef = useRef<HTMLDivElement>(null);
  useHoldPlace(scrollRef, pageRef);
  const latest = useRef({ live: live?.path, onVisibleFile, onFoldLive });
  latest.current = { live: live?.path, onVisibleFile, onFoldLive };
  const fold = useCallback((path: string, closed: boolean) => {
    setFolded((current) => new Map(current).set(path, closed));
    if (closed && path === latest.current.live) latest.current.onFoldLive();
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Only the reader's own scrolling moves the live file. A jump also scrolls,
    // and the last file can be too short to ever reach the top.
    let lastInput = -Infinity;
    let dragging = false;
    // The middle button and a finger keep the page gliding until the next input, however long that takes.
    let gliding = false;
    const endGlide = () => { gliding = false; };
    const hand = () => { lastInput = performance.now(); gliding = false; };
    // Page keys choose their own cursor file, which may be below the top file.
    const onKey = () => {
      dragging = false;
      gliding = false;
      lastInput = -Infinity;
    };
    // A press on the area itself, not on a line in it, is on its scroll bar.
    const onPointerDown = (event: PointerEvent) => {
      dragging = event.target === el;
      gliding = event.button === 1 || event.pointerType === "touch";
      lastInput = -Infinity;
    };
    // Browsers do not always report the release of a scroll bar; the next move or key tells as well.
    const onPointerUp = () => { dragging = false; };
    const onPointerMove = (event: PointerEvent) => { if (event.buttons === 0) dragging = false; };
    const onScroll = () => {
      if (!dragging && !gliding && performance.now() - lastInput > HAND_SCROLL_MS) return;
      const top = el.getBoundingClientRect().top + 40 * zoomOf(el);
      const path = sectionBelow(el, top)?.dataset.diffSection;
      if (!path || path === latest.current.live) return;
      const current = latest.current.live;
      const activeSection = Array.from(el.querySelectorAll<HTMLElement>("[data-diff-section]"))
        .find((section) => section.dataset.diffSection === current);
      if (!activeSection?.querySelector("textarea,[contenteditable=true]")) latest.current.onVisibleFile(path);
    };
    el.addEventListener("wheel", hand, { passive: true });
    // Also a press elsewhere, such as on a file in the list, which jumps there.
    window.addEventListener("pointerdown", endGlide, { passive: true, capture: true });
    el.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("keydown", onKey, true);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("wheel", hand);
      window.removeEventListener("pointerdown", endGlide, true);
      el.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("keydown", onKey, true);
      el.removeEventListener("scroll", onScroll);
    };
  }, [scrollRef]);

  return (
    <div ref={pageRef}>
      {files.map((file) => {
        const viewed = isViewed(file);
        const isLive = live?.path === file.path;
        const closed = folded.get(file.path) ?? (startsFolded(file) && !entered.has(file.path));
        const counts = stats.get(file.path);
        return (
          <section key={file.path} data-diff-section={file.path} aria-label={file.path} className="border-b border-border">
            <SectionHeader
              file={file}
              closed={closed}
              live={isLive}
              viewed={viewed}
              counts={counts}
              onFold={fold}
              onSelect={onHeader.onSelect}
              onToggleViewed={onHeader.onToggleViewed}
            />
            {closed ? null : (
              <FileBody
                {...shared}
                file={file}
                live={isLive ? live : null}
                gaps={gapsOf(file.path)}
                height={Math.min(1200, 60 + 18 * ((counts?.added ?? 10) + (counts?.removed ?? 0)))}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}
