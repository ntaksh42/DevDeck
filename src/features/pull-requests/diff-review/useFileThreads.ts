import { useCallback, useMemo, type Dispatch, type SetStateAction } from "react";
import type { PrChangedFile, PrFileDiff, PrThread, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { useThreadsOnScreen } from "./commentVersions";
import type { DiffLine } from "./diffModel";
import { isThreadShown, type CommentFilter } from "./fileFilter";
import { useNoteThreads, type ReviewNote } from "./reviewNotes";
import { placeThreads, sideHighlightRanges, threadLineIndex, threadSide, type DiffSide } from "./threadPlacement";

/** The closed threads the "active" filter keeps off a line, and which lines were opened anyway. */
export type ClosedComments = {
  byLine: ReadonlyMap<number, { count: number; side: DiffSide; open: boolean }>;
  toggle: (line: number) => void;
};

/** Ids of the closed threads opened from their line mark; the review keeps them for all its files. */
export type OpenedClosed = [ReadonlySet<number>, Dispatch<SetStateAction<ReadonlySet<number>>>];

/** One file's comment threads and private notes, on the lines they belong to. */
export function useFileThreads(input: {
  pr: ReviewPullRequestSummary;
  file: PrChangedFile | null;
  diff: PrFileDiff | undefined;
  lines: DiffLine[];
  shown: PullRequestChanges | undefined;
  latest: PullRequestChanges | undefined;
  threads: PrThread[];
  notes: ReviewNote[];
  filter: CommentFilter;
  openedClosed: OpenedClosed;
}) {
  const { pr, file, diff, lines, shown, latest, filter } = input;
  const path = file?.path;
  const own = useMemo(
    () => input.threads.filter((thread) => thread.filePath === path && isThreadShown(thread, filter === "active" ? "all" : filter)),
    [input.threads, path, filter],
  );
  const { threads: translated, settled } = useThreadsOnScreen(pr, own, file, shown, latest, diff);
  const onScreen = useMemo(() => {
    const rightLines = new Set(lines.map((line) => line.targetLine));
    return translated.map((thread) => thread.rightLine != null && thread.leftLine != null && !rightLines.has(thread.rightLine)
      ? { ...thread, rightLine: null, rightLineEnd: null, rightOffset: null, rightOffsetEnd: null }
      : thread);
  }, [lines, translated]);
  const [opened, setOpened] = input.openedClosed;
  const threads = useMemo(
    () => (filter === "active" ? onScreen.filter((thread) => !thread.isResolved || opened.has(thread.id)) : onScreen),
    [onScreen, filter, opened],
  );
  const closedLines = useMemo(() => {
    const byLine = new Map<number, { count: number; side: DiffSide; open: boolean; ids: number[] }>();
    if (filter !== "active") return byLine;
    for (const thread of onScreen) {
      const line = thread.isResolved ? threadLineIndex(lines, thread) : null;
      if (line == null) continue;
      const mark = byLine.get(line) ?? { count: 0, side: threadSide(thread), open: false, ids: [] };
      byLine.set(line, { ...mark, count: mark.count + 1, open: mark.open || opened.has(thread.id), ids: [...mark.ids, thread.id] });
    }
    return byLine;
  }, [onScreen, lines, filter, opened]);
  const toggle = useCallback(
    (line: number) => {
      const mark = closedLines.get(line);
      if (!mark) return;
      setOpened((current) => {
        const next = new Set(current);
        for (const id of mark.ids) if (mark.open) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [closedLines, setOpened],
  );
  const closed: ClosedComments = useMemo(() => ({ byLine: closedLines, toggle }), [closedLines, toggle]);
  const ownNotes = useMemo(() => input.notes.filter((note) => note.filePath === path), [input.notes, path]);
  const notes = useNoteThreads(ownNotes, lines);
  const placed = useMemo(() => placeThreads(lines, [...threads, ...notes.threads]), [lines, threads, notes]);
  const highlights = useMemo(() => sideHighlightRanges(lines, threads), [lines, threads]);
  return { placed, highlights, noteById: notes.byId, closed, settled };
}
