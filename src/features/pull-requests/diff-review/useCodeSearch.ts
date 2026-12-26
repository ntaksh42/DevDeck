import { useMemo, type Dispatch, type SetStateAction } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { findGlobalDiffMatches, searchEntries, useGlobalSearchState } from "./globalSearch";
import type { TextSearchOptions } from "./searchQuery";
import type { ReviewPanel } from "./ReviewPanels";
import type { DiffCorpusState } from "./useDiffCorpus";
import type { PendingDiffJump } from "./useDiffPosition";

/** The PR-wide search as the review drives it: opening it, F4 and the counts in the file list. */
export function useCodeSearch({ panel, setPanel, files, allFiles, corpus, onJump }: {
  panel: ReviewPanel | null;
  setPanel: Dispatch<SetStateAction<ReviewPanel | null>>;
  files: PrChangedFile[];
  allFiles: PrChangedFile[];
  corpus: DiffCorpusState;
  onJump: (jump: PendingDiffJump) => void;
}) {
  const state = useGlobalSearchState();
  const { query, caseSensitive, changedOnly, wholeWord, regex, lines, glob, everything } = state;
  const shown = panel?.kind === "search";
  const searched = everything && files.length < allFiles.length ? allFiles : files;
  const listed = searched.map((file) => file.path).join("\n");
  const find = () => findGlobalDiffMatches(searchEntries(searched, corpus, glob), query, state);
  // Every line of the pull request is read, so only when an input changes; the panel and the file list share it.
  const results = useMemo(
    () => (shown ? find() : undefined),
    [shown, query, caseSensitive, changedOnly, wholeWord, regex, lines, glob, listed, corpus.lines], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return {
    state,
    results,
    perFile: query ? results?.perFile : undefined,
    /** Opens the search with `text`, or with the selected text, or as it was left. `options`: how `text` was searched so far. */
    open(text = window.getSelection()?.toString().trim(), options?: TextSearchOptions) {
      // A new text is searched as typed, without the narrowing left from the last one.
      if (text && !text.includes("\n") && (options || text !== state.query)) {
        state.search({ query: text, regex: false, changedOnly: false, lines: "all", glob: "", ...options });
      }
      setPanel((panelNow) => ({ kind: "search", seq: panelNow?.kind === "search" ? panelNow.seq + 1 : 1 }));
    },
    step(delta: 1 | -1) {
      const found = results ?? find();
      if (!found.length) return;
      const at = found.indexOfKey(state.jumped);
      const index = at >= 0 && !state.moved ? (at + delta + found.length) % found.length : Math.min(state.active, found.length - 1);
      const [hit] = found.slice(index, index + 1);
      state.set({ active: index, jumped: found.keyAt(index), moved: false });
      onJump({ kind: "line", path: hit.path, line: hit.lineIndex });
    },
  };
}
