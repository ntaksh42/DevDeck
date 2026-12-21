import { useCallback, useMemo, useState } from "react";
import { findRepeatedChanges, plainRepeats } from "./crossFile";
import type { DiffLine } from "./diffModel";
import type { DiffCorpusState } from "./useDiffCorpus";

/** Repeated changes across the files, and the lines of a file they fade. */
export function useCrossFile(corpus: DiffCorpusState, repeatsOpen: boolean) {
  const [dimRepeats, setDimRepeats] = useState(false);
  const wanted = repeatsOpen || dimRepeats;
  const repeated = useMemo(() => (wanted && corpus.done ? findRepeatedChanges(corpus.lines) : []), [wanted, corpus]);
  const lineMarks = useCallback(
    (path: string, lines: DiffLine[]) => ({ dimmed: dimRepeats ? plainRepeats(repeated, lines, path) : undefined }),
    [dimRepeats, repeated],
  );
  return { repeated, dimRepeats, setDimRepeats, lineMarks };
}
