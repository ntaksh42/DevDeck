import { useMemo } from "react";
import type { PrChangedFile, PrFileDiff, PrThread, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { useThreadsOnScreen } from "./commentVersions";
import type { DiffLine } from "./diffModel";
import { isThreadShown, type CommentFilter } from "./fileFilter";
import { useNoteThreads, type ReviewNote } from "./reviewNotes";
import { placeThreads, sideHighlightRanges } from "./threadPlacement";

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
}) {
  const { pr, file, diff, lines, shown, latest, filter } = input;
  const path = file?.path;
  const own = useMemo(
    () => input.threads.filter((thread) => thread.filePath === path && isThreadShown(thread, filter)),
    [input.threads, path, filter],
  );
  const threads = useThreadsOnScreen(pr, own, file, shown, latest, diff);
  const ownNotes = useMemo(() => input.notes.filter((note) => note.filePath === path), [input.notes, path]);
  const notes = useNoteThreads(ownNotes, lines);
  const placed = useMemo(() => placeThreads(lines, [...threads, ...notes.threads]), [lines, threads, notes]);
  const highlights = useMemo(() => sideHighlightRanges(lines, threads), [lines, threads]);
  return { placed, highlights, noteById: notes.byId };
}
