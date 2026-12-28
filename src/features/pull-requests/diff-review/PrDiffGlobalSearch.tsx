import { isImeComposing } from "@/lib/utils";
import { useEffect, useMemo, useRef } from "react";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import type { DiffLine } from "./diffModel";
import type { DiffCorpusState } from "./useDiffCorpus";
import { findGlobalDiffMatches, searchEntries, useGlobalSearchState, type GlobalSearchState, type LineKinds } from "./globalSearch";
import { snippetStart } from "./searchQuery";

const PAGE_SIZE = 40;

export { findGlobalDiffMatches, type GlobalDiffMatch } from "./globalSearch";

const KIND_SIGN: Record<DiffLine["kind"], { sign: string; cls: string }> = {
  add: { sign: "+", cls: "text-success font-semibold" },
  del: { sign: "−", cls: "text-destructive font-semibold" },
  context: { sign: " ", cls: "text-muted-foreground" },
};

/**
 * Ctrl+Shift+F: searches across all changed files in the current diff range.
 * Arrow keys move between hits, Enter jumps (and pressing Enter again steps to
 * the next hit), Escape closes and returns focus to the diff review.
 */
export function PrDiffGlobalSearch({
  corpus,
  files,
  allFiles = files,
  search,
  results,
  focusSeq,
  onJump,
  onClose,
}: {
  corpus: DiffCorpusState;
  /** The files the list filter keeps. */
  files: PrChangedFile[];
  allFiles?: PrChangedFile[];
  /** Kept by the review so the panel reopens as it was left. */
  search?: GlobalSearchState;
  /** Already searched by the review, so the lines are read once. */
  results?: ReturnType<typeof findGlobalDiffMatches>;
  focusSeq: number;
  onJump: (path: string, lineIndex: number) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const own = useGlobalSearchState();
  const state = search ?? own;
  const { query, caseSensitive, changedOnly, wholeWord, regex, lines, glob, everything, folded } = state;
  const limited = files.length < allFiles.length;
  const searched = everything && limited ? allFiles : files;

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSeq]);

  const computed = useMemo(
    () => results ?? findGlobalDiffMatches(searchEntries(searched, corpus, glob), query, { caseSensitive, changedOnly, wholeWord, regex, lines }),
    [results, searched, corpus, glob, query, caseSensitive, changedOnly, wholeWord, regex, lines],
  );
  const matches = computed;

  const jumpedAt = matches.indexOfKey(state.jumped);
  const safeActive = jumpedAt >= 0 && state.active >= 0 && state.jumped !== null && !state.moved ? jumpedAt
    : matches.length > 0 ? Math.min(state.active, matches.length - 1) : 0;
  const start = Math.floor(safeActive / PAGE_SIZE) * PAGE_SIZE;
  const page = useMemo(() => matches.slice(start, start + PAGE_SIZE), [matches, start]);

  /** Folded files have no visible hits, so the arrows and Enter pass over them. */
  function isHidden(index: number) {
    return [...folded].some((path) => {
      const group = matches.perFile.get(path);
      return group && index >= group.start && index < group.start + group.count;
    });
  }

  function neighbour(from: number, delta: 1 | -1) {
    let index = from;
    for (let step = 0; step < matches.length; step++) {
      index = (index + delta + matches.length) % matches.length;
      if (!isHidden(index)) break;
    }
    return index;
  }

  function select(index: number) {
    inputRef.current?.focus();
    state.set({ active: index, jumped: null, moved: true });
  }

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-global-hit="${safeActive}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [safeActive, query, caseSensitive, changedOnly]);

  // Clicks use a rendered hit. Keyboard navigation wraps within a nonempty result set.
  function activateHit(index: number) {
    const hit = page[index - start] ?? matches.slice(index, index + 1)[0];
    state.set({ active: index, jumped: matches.keyAt(index), moved: false });
    onJump(hit.path, hit.lineIndex);
  }

  function stepAndJump(delta: 1 | -1) {
    activateHit(jumpedAt === safeActive || delta === -1 || isHidden(safeActive) ? neighbour(safeActive, delta) : safeActive);
  }

  function fold(path: string) {
    const next = new Set(folded);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    state.set({ folded: next });
  }

  const fileCount = matches.fileCount;
  const toggle = (on: boolean) =>
    `h-6 rounded border px-1.5 font-mono text-2xs ${on ? "border-primary bg-primary/15 font-semibold text-link" : "border-input bg-field text-muted-foreground hover:bg-accent"}`;

  return (
    <aside
      aria-label="Search in PR files"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (isImeComposing(event)) return;
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (
          (event.ctrlKey || event.metaKey) &&
          event.shiftKey &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          inputRef.current?.focus();
          inputRef.current?.select();
        } else if (event.key === "Enter" && event.target !== inputRef.current) {
          return; // Let the focused button activate normally.
        } else if (event.key === "ArrowDown" && matches.length > 0) {
          event.preventDefault();
          select(neighbour(safeActive, 1));
        } else if (event.key === "ArrowUp" && matches.length > 0) {
          event.preventDefault();
          select(neighbour(safeActive, -1));
        } else if (event.key === "Enter" && matches.length > 0) {
          event.preventDefault();
          stepAndJump(event.shiftKey ? -1 : 1);
        }
      }}
      className="ml-2 flex w-80 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-xs shadow-pane"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-2.5 py-2">
        <span className="flex items-center gap-1.5 font-semibold text-foreground">
          <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          Search in PR
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close PR search"
          title="Close (Esc)"
          className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="space-y-1.5 border-b border-border p-2">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => state.search({ query: e.target.value })}
          placeholder="Search across changed files…"
          aria-label="Search across changed files"
          className="h-7 w-full rounded border border-input bg-field px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" aria-pressed={caseSensitive} title="Match case" className={toggle(caseSensitive)}
            onClick={() => state.search({ caseSensitive: !caseSensitive })}>Aa</button>
          <button type="button" aria-pressed={wholeWord} aria-label="Whole word" title="Whole word" className={toggle(wholeWord)}
            onClick={() => state.search({ wholeWord: !wholeWord })}>ab</button>
          <button type="button" aria-pressed={regex} aria-label="Regular expression" title="Regular expression" className={toggle(regex)}
            onClick={() => state.search({ regex: !regex })}>.*</button>
          <button type="button" aria-pressed={changedOnly} title="Only search added and removed lines" className={toggle(changedOnly)}
            onClick={() => state.search({ changedOnly: !changedOnly })}>Changed lines only</button>
          <div role="group" aria-label="Lines to search" className="flex gap-0.5">
            {([["all", "All"], ["add", "Added"], ["del", "Removed"]] as [LineKinds, string][]).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={lines === value} className={toggle(lines === value)}
                onClick={() => state.search({ lines: value })}>{label}</button>
            ))}
          </div>
        </div>
        <input type="search" aria-label="Files to search" placeholder="Files: *.ts, !*.test.ts" value={glob}
          onChange={(e) => state.search({ glob: e.target.value })}
          className="h-6 w-full rounded border border-input bg-field px-2 text-2xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring" />
        {limited ? (
          <div className="flex items-center justify-between gap-2 rounded border border-warning/60 bg-warning/10 px-1.5 py-0.5 text-2xs">
            <span>{everything ? "Searching all files" : `Filtered: ${files.length} of ${allFiles.length} files`}</span>
            <button type="button" className="font-semibold text-link" onClick={() => state.search({ everything: !everything })}>
              {everything ? "Use the file filter" : "Search all files"}
            </button>
          </div>
        ) : null}
        <div data-search-count className="text-right tabular-nums text-2xs text-muted-foreground">
          {matches.invalid ? "" : !corpus.done ? "Loading…" : query ? `${matches.length}${matches.truncated ? "+" : ""} in ${fileCount} ${fileCount === 1 ? "file" : "files"}` : ""}
        </div>
      </div>
      <div ref={listRef} role="listbox" aria-label="PR search results" className="min-h-0 flex-1 overflow-auto">
        {!query ? (
          <p className="p-3 text-muted-foreground">Type to search across all changed files in this PR.</p>
        ) : matches.invalid ? (
          <p className="p-3 text-muted-foreground">Invalid or too slow regular expression.</p>
        ) : !corpus.done && matches.length === 0 ? (
          <p className="p-3 text-muted-foreground">Indexing changed files…</p>
        ) : matches.length === 0 ? (
          <p className="p-3 text-muted-foreground">No matches found.</p>
        ) : (
          page.map((hit, offset) => {
            const index = start + offset;
            const prevPath = offset > 0 ? page[offset - 1].path : null;
            const showHeader = hit.path !== prevPath;
            const sign = KIND_SIGN[hit.kind];
            const from = snippetStart(hit.text, hit.matchStart);
            const before = (from ? "…" : "") + hit.text.slice(from, hit.matchStart);
            const matched = hit.text.slice(hit.matchStart, hit.matchStart + hit.matchLength);
            const after = hit.text.slice(hit.matchStart + hit.matchLength);
            return (
              <div key={`${hit.path}:${hit.lineIndex}:${hit.matchStart}`}>
                {showHeader ? (
                  <button type="button" aria-expanded={!folded.has(hit.path)} onClick={() => fold(hit.path)} title={hit.path}
                    className="sticky top-0 flex w-full items-center gap-1 border-y border-border/60 bg-muted px-2.5 py-1 text-left font-code text-2xs font-medium text-muted-foreground">
                    {folded.has(hit.path) ? <ChevronRight className="h-3 w-3 shrink-0" /> : <ChevronDown className="h-3 w-3 shrink-0" />}
                    <span className="min-w-0 flex-1 truncate">{hit.path.replace(/^\/+/, "")}</span>
                    <span className="tabular-nums">{matches.perFile.get(hit.path)?.count}</span>
                  </button>
                ) : null}
                {folded.has(hit.path) ? null : (
                <button
                  type="button"
                  role="option"
                  aria-selected={index === safeActive}
                  tabIndex={-1}
                  data-global-hit={index}
                  onClick={() => { inputRef.current?.focus(); activateHit(index); }}
                  // The scroll margin keeps the hit clear of the sticky file name above it.
                  className={`flex w-full scroll-mt-7 items-baseline gap-1.5 px-2.5 py-1 text-left font-code text-xs ${
                    index === safeActive
                      ? "bg-primary/15 shadow-[inset_3px_0_0_hsl(var(--primary))]"
                      : "hover:bg-accent"
                  }`}
                >
                  <span className={`w-3 shrink-0 text-center ${sign.cls}`}>{sign.sign}</span>
                  <span className="w-8 shrink-0 text-right tabular-nums text-2xs text-muted-foreground">
                    {hit.lineNumber != null ? `L${hit.lineNumber}` : ""}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {before}
                    <mark className="rounded-xs bg-warning/35 px-0.5 text-foreground">{matched}</mark>
                    {after}
                  </span>
                </button>
                )}
              </div>
            );
          })
        )}
      </div>
      {matches.length > PAGE_SIZE && (
        <div className="flex items-center justify-between border-t border-border px-2 py-1 tabular-nums">
          <button type="button" className="text-link disabled:text-muted-foreground" disabled={!start}
            onClick={() => select(start - PAGE_SIZE)}>Previous</button>
          {start + 1}–{Math.min(matches.length, start + PAGE_SIZE)} / {matches.length}
          <button type="button" className="text-link disabled:text-muted-foreground" disabled={start + PAGE_SIZE >= matches.length}
            onClick={() => select(start + PAGE_SIZE)}>Next</button>
        </div>
      )}
      {corpus.done && corpus.remaining > 0 && (
        <button type="button" className="border-t border-border px-2 py-1 text-link"
          onClick={() => { inputRef.current?.focus(); corpus.loadMore?.(); }}>
          Load more files ({corpus.remaining} remaining)
        </button>
      )}
      {corpus.failed && (
        <p className="border-t border-border px-2.5 py-1 text-2xs text-muted-foreground">
          Some files could not be read and are left out.
        </p>
      )}
      <div className="border-t border-border bg-muted/40 px-2.5 py-1.5 text-2xs text-muted-foreground">
        ↑↓ select · Enter jump · F4 next from the code · Esc close
      </div>
    </aside>
  );
}
