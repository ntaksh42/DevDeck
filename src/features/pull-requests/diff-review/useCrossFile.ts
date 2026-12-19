import { useCallback, useMemo, useState } from "react";
import { findMovedBlocks, findRepeatedChanges, movedElsewhere, plainRepeats } from "./crossFile";
import type { DiffLine } from "./diffModel";
import type { DiffCorpusState } from "./useDiffCorpus";

/** Moved code and repeated changes across the files, and how they mark a file's lines. */
export function useCrossFile(corpus: DiffCorpusState, repeatsOpen: boolean) {
  const [dimRepeats, setDimRepeats] = useState(false);
  const moved = useMemo(() => (corpus.done ? findMovedBlocks(corpus.lines) : []), [corpus]);
  const wanted = repeatsOpen || dimRepeats;
  const repeated = useMemo(() => (wanted && corpus.done ? findRepeatedChanges(corpus.lines) : []), [wanted, corpus]);
  const lineMarks = useCallback(
    (path: string, lines: DiffLine[]) => ({
      elsewhere: movedElsewhere(moved, corpus.lines, path),
      dimmed: dimRepeats ? plainRepeats(repeated, lines, path) : undefined,
    }),
    [moved, corpus.lines, dimRepeats, repeated],
  );
  /** The moved block a line belongs to, on either side. */
  const movedAt = (path: string | undefined, line: number | null) =>
    moved.find((block) => [block.from, block.to].some((at) => at.path === path && line != null && line >= at.start && line <= at.end));
  return { moved, repeated, dimRepeats, setDimRepeats, lineMarks, movedAt };
}
