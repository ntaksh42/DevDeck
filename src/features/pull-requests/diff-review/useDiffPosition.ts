import { useLayoutEffect, useRef, useState, type RefObject, type SetStateAction } from "react";
import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import type { DiffLine, DiffSegment } from "./diffModel";
import { stepGapExpansion, type RevealedLines } from "./PrDiffGapBar";
import { zoomOf } from "./diffWindow";
import { resetPane, settlePane } from "./paneSlack";
import { isThreadShown } from "./fileFilter";
import { fileIndex } from "./fileTree";
import { viewTop } from "./pageDiff";
import type { DiffSide, LineThreads } from "./threadPlacement";
import { firstOnSide, halfOf } from "./splitPairs";
import { nextChangeTarget, nextThreadTarget } from "./usePrDiffKeyboard";

/**
 * `"keep"` leaves the page where it is while the line is wholly in view, and acts as `"upper"` otherwise;
 * `"keepThread"` asks the same of the comments under it.
 */
export type DiffScrollAlign = "nearest" | "upper" | "keep" | "keepThread";

type Position = {
  /** Not set until the reader moves it: the file's first change. */
  cursor?: number | null;
  gaps: RevealedLines;
  jumpSeq: number;
  align: DiffScrollAlign;
};
const START: Position = { gaps: new Set<number>(), jumpSeq: 0, align: "nearest" };

/**
 * Sent to the scroll area after a jump: its scroll event only comes with the next frame.
 * `detail` is the element jumped to, which has to stay in place while the files around it are drawn.
 */
export const DIFF_JUMPED = "diff-jumped";

/**
 * Sent after `scrollTop` made up for a file's own rows being drawn; `detail` is by how much.
 * Not a jump: files above can have been drawn at the same moment, and that is still to be made up for.
 */
export const DIFF_ROWS_HELD = "diff-rows-held";

/** Whether all of `row` and `threads` can be seen: not under the bar at the top or the sideways scroll bar. */
function isShown(pane: HTMLElement, row: HTMLElement, threads: HTMLElement[]): boolean {
  const zoom = zoomOf(pane);
  const covered = parseFloat(getComputedStyle(row).scrollMarginBottom) || 0;
  const bottom = pane.getBoundingClientRect().top + (pane.clientHeight - covered) * zoom;
  const end = Math.max(...[row, ...threads].map((el) => el.getBoundingClientRect().bottom));
  return row.getBoundingClientRect().top >= viewTop(pane) - 1 && end <= bottom + 1;
}

/**
 * Scrolls `container` vertically so `[data-diff-line="${line}"]` is brought
 * into view. `"upper"` places the top of the row a third of the way down the
 * pane, which leaves more room for what follows it, without touching horizontal scroll (`scrollLeft`); `"nearest"` keeps an
 * already-visible row where it is. See `DiffScrollAlign` for the others.
 */
export function scrollDiffLineIntoView(
  container: HTMLElement,
  line: number,
  align: DiffScrollAlign = "nearest",
  /** Where the row is looked up, when the container holds several files. */
  rows: HTMLElement = container,
): void {
  const row = rows.querySelector<HTMLElement>(`[data-diff-line="${line}"]`);
  if (!row) return;
  settlePane(container);
  const threads = align === "keepThread" ? [...rows.querySelectorAll<HTMLElement>(`[data-diff-thread="${line}"]`)] : [];
  const stays = align.startsWith("keep") && container.clientHeight > 0 && isShown(container, row, threads);
  if (stays) {
    // The cursor moves alone.
  } else if (align !== "nearest" && container.clientHeight > 0) {
    const paneRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const delta = (rowRect.top - paneRect.top) / zoomOf(container) - container.clientHeight / 3;
    container.scrollTop += delta;
  } else row.scrollIntoView?.({ block: align === "nearest" ? "nearest" : "center" });
  container.dispatchEvent(new CustomEvent(DIFF_JUMPED, { detail: row }));
}

/** One file's part of the page that shows all files. */
export function fileSection(container: HTMLElement | null, path: string | undefined): HTMLElement | null {
  const sections = container?.querySelectorAll<HTMLElement>("[data-diff-section]") ?? [];
  return [...sections].find((section) => section.dataset.diffSection === path) ?? null;
}

/** Scrolls to the start of a file, where its heading and what is on no line (a comment on the whole file) stand. */
export function showFileTop(container: HTMLElement | null, path: string): void {
  const section = fileSection(container, path);
  if (container) settlePane(container);
  if (section) section.scrollIntoView?.({ block: "start" });
  else container?.scrollTo?.({ top: 0 });
  container?.dispatchEvent(new CustomEvent(DIFF_JUMPED, { detail: section }));
}

export function useDiffPosition(
  key: string | null,
  first: number | null,
  scrollRef: RefObject<HTMLDivElement | null>,
  /** Set while all files are on one page: only jumps scroll, inside this element. */
  livePath: string | null = null,
) {
  const [positions, setPositions] = useState(() => new Map<string, Position>());
  const offsets = useRef(new Map<string, { top: number; left: number }>());
  const { cursor = first, gaps, jumpSeq, align } = (key && positions.get(key)) || START;
  function updateAt(at: string | null, patch: (current: Position) => Partial<Position>) {
    if (!at) return;
    setPositions((previous) => {
      const current = previous.get(at) ?? START;
      return new Map(previous).set(at, { ...current, ...patch(current) });
    });
  }
  const update = (patch: (current: Position) => Partial<Position>) => updateAt(key, patch);

  // A file switch can unmount the rows before the browser delivers its scroll event.
  function rememberScroll() {
    const el = scrollRef.current;
    if (el) settlePane(el);
    if (key && el && livePath == null) offsets.current.set(key, { top: el.scrollTop, left: el.scrollLeft });
  }

  const previousKey = useRef<string | null>(null);
  const previousJump = useRef(jumpSeq);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const changed = previousKey.current !== key;
    previousKey.current = key;
    // Each file has its own counter. Switching files by scrolling is not a jump.
    const jumped = !changed && previousJump.current !== jumpSeq;
    previousJump.current = jumpSeq;
    if (livePath != null) {
      const section = fileSection(el, livePath);
      if (section && cursor != null && jumped) scrollDiffLineIntoView(el, cursor, align, section);
      return;
    }
    const saved = key && offsets.current.get(key);
    if (changed) {
      resetPane(el);
      el.scrollTo?.(saved || { top: 0, left: 0 });
      // React can use the rows of the last file again: their place there says nothing about this one.
      el.dispatchEvent(new CustomEvent(DIFF_JUMPED));
    }
    // A reader can scroll away from the selected line without moving it.
    if (cursor != null && !(changed && saved)) {
      scrollDiffLineIntoView(el, cursor, align);
    }
    if (!key) return;
    const save = () => offsets.current.set(key, { top: el.scrollTop, left: el.scrollLeft });
    save();
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, [key, cursor, jumpSeq, align, scrollRef, livePath]);

  return {
    cursor,
    jumpSeq,
    expandedGaps: gaps,
    rememberScroll,
    setCursor: (line: number | null, nextAlign: DiffScrollAlign = "nearest") =>
      update((p) => ({ cursor: line, align: nextAlign, jumpSeq: p.jumpSeq + 1 })),
    setExpandedGaps: (value: SetStateAction<RevealedLines>) =>
      update((p) => ({ gaps: typeof value === "function" ? value(p.gaps) : value })),
    /** The same for a file without the cursor, on the page that shows all files. */
    gapsAt: (at: string) => (positions.get(at) ?? START).gaps,
    setGapsAt: (at: string, change: (gaps: RevealedLines) => RevealedLines) => updateAt(at, (p) => ({ gaps: change(p.gaps) })),
  };
}

/** A comment on several lines: the first of them, and the button the focus goes back to. */
export type CommentStart = { startIndex: number; trigger: HTMLButtonElement };

export type PendingDiffJump =
  | { kind: "change"; path: string; edge: "first" | "last"; align?: DiffScrollAlign; side?: DiffSide }
  | { kind: "line"; path: string; line: number; align?: DiffScrollAlign; side?: DiffSide; comment?: boolean; from?: CommentStart }
  /** A place known by what is on it, looked up once the file's lines are there. */
  | { kind: "find"; path: string; find: (lines: DiffLine[], threads: LineThreads) => number | null; align?: DiffScrollAlign; side?: DiffSide; keepSelection?: boolean };

/** The jump to a comment thread, on whatever line it sits by then. */
export function threadJump(thread: PrThread): PendingDiffJump {
  return {
    kind: "find",
    path: thread.filePath ?? "",
    align: "keepThread",
    find: (_lines, byLine) => [...byLine].find(([, list]) => list.some((candidate) => candidate.id === thread.id))?.[0] ?? null,
  };
}

/** The jump to a comment known from elsewhere: its thread, or its line when the thread is not shown. */
export function linkedThreadJump({ id, filePath, line }: { id: number; filePath: string; line: number | null }): PendingDiffJump {
  return {
    kind: "find",
    path: filePath,
    find: (lines, byLine) => {
      const thread = [...byLine].find(([, list]) => list.some((candidate) => candidate.id === id))?.[0];
      const at = thread ?? (line == null ? -1 : lines.findIndex((row) => row.targetLine === line));
      return at < 0 ? null : at;
    },
  };
}

/** Resolves a cross-file jump once the destination file's diff has loaded. */
export function usePendingDiffJump({
  pendingJump,
  setPendingJump,
  selectedPath,
  ready,
  threadsReady = true,
  lines,
  segments,
  starts,
  threadsByLine,
  setCursor,
  setExpandedGaps,
  onArrive,
}: {
  pendingJump: PendingDiffJump | null;
  setPendingJump: (next: PendingDiffJump | null) => void;
  selectedPath: string | null;
  ready: boolean;
  /** False while the lines the comments are on are still being worked out. */
  threadsReady?: boolean;
  lines: DiffLine[];
  segments: DiffSegment[];
  starts: number[];
  threadsByLine: LineThreads;
  setCursor: (line: number | null, align?: DiffScrollAlign) => void;
  setExpandedGaps: (value: SetStateAction<RevealedLines>) => void;
  onArrive: (jump: PendingDiffJump, line: number | null) => void;
}) {
  // Before the paint, or the file shows at another place for a frame first.
  useLayoutEffect(() => {
    if (!pendingJump || pendingJump.path !== selectedPath || !ready) return;
    if (!threadsReady && pendingJump.kind === "find") return;
    let line: number | null | undefined;
    const align = pendingJump.align ?? "upper";
    if (pendingJump.kind === "line" || pendingJump.kind === "find") {
      if (pendingJump.kind === "line") {
        line = pendingJump.line;
      } else line = pendingJump.find(lines, threadsByLine);
      const gap = segments.find((segment) => segment.kind === "gap" && segment.rows.includes(lines[line!]));
      if (gap?.kind === "gap") setExpandedGaps((prev) => stepGapExpansion(prev, gap.id, gap.rows.length, "all"));
    } else {
      line = pendingJump.edge === "first" ? starts[0] : starts[starts.length - 1];
      if (line != null && pendingJump.side) line = firstOnSide(lines, line, pendingJump.side);
    }
    setCursor(line ?? (lines.length > 0 ? 0 : null), line != null ? align : "nearest");
    onArrive(pendingJump, line ?? null);
    setPendingJump(null);
  }, [
    pendingJump,
    setPendingJump,
    selectedPath,
    ready,
    threadsReady,
    lines,
    segments,
    starts,
    threadsByLine,
    setCursor,
    setExpandedGaps,
    onArrive,
  ]);
}

/** An unresolved comment of the pull request itself; private notes have negative ids. */
const isActiveComment = (thread: PrThread) => thread.id > 0 && isThreadShown(thread, "active");

/** Builds the handlers that step through changes (N/P), threads (Alt+N/Alt+P) and active comments across files. */
export function buildDiffSteppers({
  files,
  selectedFile,
  starts,
  cursor,
  lines,
  side,
  allFiles,
  allRangeFiles,
  threadsByLine,
  threads,
  shownThread,
  waiting = false,
  onJumpInFile,
  onJumpOtherFile,
}: {
  files: PrChangedFile[];
  selectedFile: PrChangedFile | null;
  starts: number[];
  cursor: number | null;
  lines: DiffLine[];
  /** The half in use in the split view, which N / P keep to; null in one column. */
  side: DiffSide | null;
  /** Also the files the list filter hides. */
  allFiles: PrChangedFile[];
  /** Files across the full pull request when viewing a narrower range. */
  allRangeFiles?: PrChangedFile[];
  threadsByLine: LineThreads;
  threads: PrThread[];
  shownThread: (thread: PrThread) => boolean;
  /** The file gone to is still loading: another press would pass over what is in it. */
  waiting?: boolean;
  onJumpInFile: (lineIndex: number, align: DiffScrollAlign) => void;
  onJumpOtherFile: (jump: PendingDiffJump) => void;
}) {
  const index = fileIndex(files, selectedFile);
  // Alt+N / Alt+P stop at the active comments only, unless the filter shows just the closed ones.
  const onlyClosed = !threads.some((thread) => isActiveComment(thread) && shownThread(thread));
  const stopsAt = (thread: PrThread) => shownThread(thread) && (onlyClosed || isActiveComment(thread));
  const stopsIn = (placed: LineThreads) => [...placed].filter(([, on]) => on.some(stopsAt)).map(([line]) => line);
  return {
    moveChange: (direction: 1 | -1) => {
      if (waiting) return;
      const half = side && halfOf(lines[cursor ?? -1], side);
      const land = (line: number) => (half ? firstOnSide(lines, line, half) : line);
      // On the right half the first line of a change comes after its start: P must not stop at the same change again.
      const start = starts.filter((at) => at <= (cursor ?? -1)).pop();
      const from = start != null && land(start) === cursor ? start : cursor;
      const target = nextChangeTarget(starts, from, direction, files, index);
      if (!target) return;
      if ("line" in target) onJumpInFile(land(target.line), "keep");
      else onJumpOtherFile({ kind: "change", path: target.file.path, edge: target.edge, align: "keep", ...(half ? { side: half } : {}) });
    },
    moveThread: (direction: 1 | -1) => {
      if (waiting) return;
      const target = nextThreadTarget(stopsIn(threadsByLine), cursor, direction, files, index, (file) =>
        threads.some(
          (t) => t.filePath === file.path && (t.rightLine != null || t.leftLine != null) && stopsAt(t),
        ),
      );
      if (!target) return;
      if ("line" in target) onJumpInFile(target.line, "keepThread");
      else onJumpOtherFile({
        kind: "find", path: target.file.path, align: "keepThread",
        find: (_lines, placed) => stopsIn(placed).sort((a, b) => (a - b) * direction)[0] ?? null,
      });
    },
    /** The next active comment, from the first one again after the last. */
    nextActiveComment: () => {
      const find = (_lines: DiffLine[], placed: LineThreads) =>
        [...placed].filter(([, on]) => on.some(isActiveComment)).map(([line]) => line).sort((a, b) => a - b)[0] ?? null;
      const here = [...threadsByLine].filter(([, on]) => on.some(isActiveComment)).map(([line]) => line);
      const pool = allRangeFiles?.length ? allRangeFiles : allFiles;
      const at = pool.findIndex((file) => file.path === selectedFile?.path);
      // The filter hides the comments of this file until the caller changes it: they come before the next file's.
      const hiddenHere = threads.some((thread) => thread.filePath === selectedFile?.path && isActiveComment(thread) && !shownThread(thread));
      if (selectedFile && hiddenHere) return onJumpOtherFile({ kind: "find", path: selectedFile.path, align: "keepThread", find });
      const has = (file: PrChangedFile) => threads.some((thread) => thread.filePath === file.path && isActiveComment(thread));
      const target = nextThreadTarget(here, cursor, 1, pool, at, has);
      if (target && "line" in target) onJumpInFile(target.line, "keepThread");
      else if (target) onJumpOtherFile({ kind: "find", path: target.file.path, align: "keepThread", find });
      else if (selectedFile && has(selectedFile)) onJumpOtherFile({ kind: "find", path: selectedFile.path, align: "keepThread", find });
    },
  };
}
