import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import type { DiffLine } from "./diffModel";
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

const PAGE_SIZE = 40;

/** Pure search across pre-built diff lines of multiple PR files. */
export function findGlobalDiffMatches(
  corpus: { path: string; lines: DiffLine[] }[],
  query: string,
  options: { caseSensitive: boolean; changedOnly: boolean },
) {
  const needle = options.caseSensitive ? query : query.toLowerCase();
  // Store just line indices per matching file. Materialize text and offsets
  // only for the visible page, even when every line in the PR matches.
  const groups: { file: (typeof corpus)[number]; start: number; indices: number[] }[] = [];
  const normalize = (text: string) => options.caseSensitive ? text : text.toLowerCase();
  let count = 0;
  if (needle) {
    for (const file of corpus) {
      const indices: number[] = [];
      for (let i = 0; i < file.lines.length; i++) {
        const line = file.lines[i];
        if (options.changedOnly && line.kind === "context") continue;
        if (normalize(line.text).includes(needle)) indices.push(i);
      }
      if (indices.length) groups.push({ file, start: count, indices });
      count += indices.length;
    }
  }

  function slice(from: number, to: number): GlobalDiffMatch[] {
    const hits: GlobalDiffMatch[] = [];
    for (const { file, start, indices } of groups) {
      if (start >= to) break;
      const end = Math.min(to - start, indices.length);
      for (let i = Math.max(0, from - start); i < end; i++) {
        const lineIndex = indices[i];
        const line = file.lines[lineIndex];
        hits.push({
          path: file.path,
          lineIndex,
          lineNumber: line.targetLine ?? line.baseLine,
          kind: line.kind,
          text: line.text,
          matchStart: normalize(line.text).indexOf(needle),
          matchLength: query.length,
        });
      }
    }
    return hits;
  }
  return { length: count, fileCount: groups.length, slice };
}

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
  focusSeq,
  onJump,
  onClose,
}: {
  corpus: DiffCorpusState;
  files: PrChangedFile[];
  focusSeq: number;
  onJump: (path: string, lineIndex: number) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [changedOnly, setChangedOnly] = useState(false);
  const [active, setActive] = useState(0);
  const [lastJumped, setLastJumped] = useState<number | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSeq]);

  // In the order of the file list, and only the files it shows.
  const entries = useMemo(
    () => files.flatMap((file) => (corpus.lines.has(file.path) ? [{ path: file.path, lines: corpus.lines.get(file.path)! }] : [])),
    [files, corpus.lines],
  );

  const matches = useMemo(
    () =>
      findGlobalDiffMatches(entries, query, {
        caseSensitive,
        changedOnly,
      }),
    [entries, query, caseSensitive, changedOnly],
  );

  useEffect(() => {
    setActive(0);
    setLastJumped(null);
  }, [query, caseSensitive, changedOnly]);

  const safeActive = matches.length > 0 ? Math.min(active, matches.length - 1) : 0;

  const start = Math.floor(safeActive / PAGE_SIZE) * PAGE_SIZE;

  const page = useMemo(() => matches.slice(start, start + PAGE_SIZE), [matches, start]);

  function select(index: number) {
    inputRef.current?.focus();
    setLastJumped(null);
    setActive(index);
  }

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-global-hit="${safeActive}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [safeActive, query, caseSensitive, changedOnly]);

  function activateHit(index: number) {
    const hit = page[index - start] ?? matches.slice(index, index + 1)[0];
    if (!hit) return;
    setActive(index);
    setLastJumped(index);
    onJump(hit.path, hit.lineIndex);
  }

  function stepAndJump(delta: 1 | -1) {
    if (matches.length === 0) return;
    const next =
      lastJumped === safeActive
        ? (safeActive + delta + matches.length) % matches.length
        : delta === -1
          ? (safeActive - 1 + matches.length) % matches.length
          : safeActive;
    activateHit(next);
  }

  const fileCount = matches.fileCount;

  return (
    <aside
      aria-label="Search in PR files"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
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
          select((safeActive + 1) % matches.length);
        } else if (event.key === "ArrowUp" && matches.length > 0) {
          event.preventDefault();
          select((safeActive - 1 + matches.length) % matches.length);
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
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search across changed files…"
          aria-label="Search across changed files"
          className="h-7 w-full rounded border border-input bg-field px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={caseSensitive}
            title="Match case"
            onClick={() => setCaseSensitive((v) => !v)}
            className={`h-6 rounded border px-1.5 font-mono text-2xs ${
              caseSensitive
                ? "border-primary bg-primary/15 font-semibold text-link"
                : "border-input bg-field text-muted-foreground hover:bg-accent"
            }`}
          >
            Aa
          </button>
          <button
            type="button"
            aria-pressed={changedOnly}
            title="Only search added and removed lines"
            onClick={() => setChangedOnly((v) => !v)}
            className={`h-6 rounded border px-2 text-2xs ${
              changedOnly
                ? "border-primary bg-primary/15 font-medium text-link"
                : "border-input bg-field text-muted-foreground hover:bg-accent"
            }`}
          >
            Changed lines only
          </button>
          <span className="ml-auto tabular-nums text-2xs text-muted-foreground">
            {!corpus.done
              ? "Loading…"
              : query
                ? `${matches.length} in ${fileCount} ${fileCount === 1 ? "file" : "files"}`
                : ""}
          </span>
        </div>
      </div>
      <div ref={listRef} role="listbox" aria-label="PR search results" className="min-h-0 flex-1 overflow-auto">
        {!query ? (
          <p className="p-3 text-muted-foreground">Type to search across all changed files in this PR.</p>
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
            const before = hit.text.slice(0, hit.matchStart);
            const matched = hit.text.slice(hit.matchStart, hit.matchStart + hit.matchLength);
            const after = hit.text.slice(hit.matchStart + hit.matchLength);
            return (
              <div key={`${hit.path}:${hit.lineIndex}`}>
                {showHeader ? (
                  <div
                    className="sticky top-0 truncate border-y border-border/60 bg-muted/80 px-2.5 py-1 font-mono text-2xs font-medium text-muted-foreground"
                    title={hit.path}
                  >
                    {hit.path.replace(/^\/+/, "")}
                  </div>
                ) : null}
                <button
                  type="button"
                  role="option"
                  aria-selected={index === safeActive}
                  tabIndex={-1}
                  data-global-hit={index}
                  onClick={() => { inputRef.current?.focus(); activateHit(index); }}
                  className={`flex w-full items-baseline gap-1.5 px-2.5 py-1 text-left font-mono text-xs ${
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
        ↑↓ select · Enter jump · Esc close
      </div>
    </aside>
  );
}
