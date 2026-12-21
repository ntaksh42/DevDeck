import { useState } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import type { DiffLine } from "./diffModel";
import { matchesGlobs, searchPattern, spansOf } from "./searchQuery";
import type { DiffCorpusState } from "./useDiffCorpus";

export type GlobalDiffMatch = {
  path: string;
  lineIndex: number;
  lineNumber: number | null;
  kind: DiffLine["kind"];
  text: string;
  matchStart: number;
  matchLength: number;
};

/** More hits than anyone steps through; reading on would only cost memory. */
const MAX_HITS = 5000;

export type LineKinds = "all" | "changed" | "add" | "del";

export type GlobalSearchOptions = {
  caseSensitive: boolean;
  changedOnly: boolean;
  wholeWord?: boolean;
  regex?: boolean;
  lines?: LineKinds;
};

/** Pure search across pre-built diff lines of multiple PR files; one hit per occurrence. */
export function findGlobalDiffMatches(corpus: { path: string; lines: DiffLine[] }[], query: string, options: GlobalSearchOptions) {
  const pattern = query ? searchPattern(query, { wholeWord: false, regex: false, ...options }) : null;
  const kinds = options.lines ?? "all";
  // Positions only: text is materialized for the visible page, even when every line in the PR matches.
  const groups: { file: (typeof corpus)[number]; start: number; hits: [line: number, start: number, end: number][] }[] = [];
  let count = 0;
  if (pattern) {
    for (const file of corpus) {
      const hits: [number, number, number][] = [];
      file.lines.forEach((line, index) => {
        if (count + hits.length >= MAX_HITS) return;
        if (options.changedOnly && line.kind === "context") return;
        if (kinds === "changed" ? line.kind === "context" : kinds !== "all" && line.kind !== kinds) return;
        for (const { start, end } of spansOf(line.text, pattern)) hits.push([index, start, end]);
      });
      if (hits.length) groups.push({ file, start: count, hits });
      count += hits.length;
    }
  }

  function slice(from: number, to: number): GlobalDiffMatch[] {
    const result: GlobalDiffMatch[] = [];
    for (const { file, start, hits } of groups) {
      if (start >= to) break;
      for (let i = Math.max(0, from - start); i < Math.min(to - start, hits.length); i++) {
        const [lineIndex, matchStart, end] = hits[i];
        const line = file.lines[lineIndex];
        result.push({
          path: file.path, lineIndex, lineNumber: line.targetLine ?? line.baseLine, kind: line.kind,
          text: line.text, matchStart, matchLength: end - matchStart,
        });
      }
    }
    return result;
  }
  /** A hit by what it is on, so a change of the results does not move the reader's place. */
  function keyAt(index: number): string | null {
    const hit = slice(index, index + 1)[0];
    return hit ? `${hit.path}:${hit.lineIndex}:${hit.matchStart}` : null;
  }
  function indexOfKey(key: string | null): number {
    if (key == null) return -1;
    for (const { file, start, hits } of groups) {
      if (!key.startsWith(`${file.path}:`)) continue;
      const at = hits.findIndex(([line, from]) => key === `${file.path}:${line}:${from}`);
      if (at >= 0) return start + at;
    }
    return -1;
  }
  return {
    keyAt,
    indexOfKey,
    truncated: count >= MAX_HITS,
    length: count,
    fileCount: groups.length,
    invalid: Boolean(query) && !pattern,
    perFile: new Map(groups.map((group) => [group.file.path, { start: group.start, count: group.hits.length }])),
    slice,
  };
}

/** What the reader typed and where they are; kept while the panel is closed. */
export function useGlobalSearchState() {
  const [state, setState] = useState({
    query: "", caseSensitive: false, changedOnly: false, wholeWord: false, regex: false,
    lines: "all" as LineKinds, glob: "",
    /** Search the files the list filter hides too. */
    everything: false,
    active: 0,
    /** The hit last jumped to, so Enter steps on. */
    jumped: null as string | null,
    /** The reader moved the selection after the last jump. */
    moved: false,
    folded: new Set<string>() as ReadonlySet<string>,
  });
  type State = typeof state;
  const set = (patch: Partial<State>) => setState((current) => ({ ...current, ...patch }));
  /** A change of what is searched starts from the first hit again. */
  const search = (patch: Partial<State>) => set({ ...patch, active: 0, jumped: null });
  return { ...state, set, search };
}

export type GlobalSearchState = ReturnType<typeof useGlobalSearchState>;

/** In the order of the file list, and only the files that are searched. */
export function searchEntries(files: PrChangedFile[], corpus: DiffCorpusState, glob: string) {
  return files.flatMap((file) =>
    corpus.lines.has(file.path) && matchesGlobs(file.path, glob) ? [{ path: file.path, lines: corpus.lines.get(file.path)! }] : []);
}
