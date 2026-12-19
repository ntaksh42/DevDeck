import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { DiffLine } from "./diffModel";

/** Returns the indices of diff lines matching `query`. */
export function findMatchingLines(
  lines: DiffLine[],
  query: string,
  caseSensitive: boolean,
): number[] {
  const needle = caseSensitive ? query : query.toLowerCase();
  if (!needle) return [];
  const matches: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const haystack = caseSensitive ? lines[i].text : lines[i].text.toLowerCase();
    if (haystack.includes(needle)) matches.push(i);
  }
  return matches;
}

/** Manages in-file code search state and jumping between matching lines. */
export function usePrDiffSearch(
  lines: DiffLine[],
  fileKey: string | null,
  onJump: (lineIndex: number) => void,
  onReturnFocus: () => void,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matchIndex, setMatchIndex] = useState(0);

  const matches = useMemo(
    () => (open ? findMatchingLines(lines, query, caseSensitive) : []),
    [open, lines, query, caseSensitive],
  );
  const matchSet = useMemo(() => new Set(matches), [matches]);

  useEffect(() => {
    setMatchIndex(0);
  }, [query, caseSensitive, fileKey]);

  const activeLine = matches.length > 0 ? (matches[matchIndex % matches.length] ?? null) : null;

  function openBar() {
    setOpen(true);
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  }

  function closeBar() {
    setOpen(false);
    onReturnFocus();
  }

  function step(delta: 1 | -1) {
    if (matches.length === 0) return;
    const next = (matchIndex + delta + matches.length) % matches.length;
    setMatchIndex(next);
    onJump(matches[next]);
  }

  function setQueryAndJump(nextQuery: string) {
    setQuery(nextQuery);
    const nextMatches = findMatchingLines(lines, nextQuery, caseSensitive);
    if (nextMatches.length > 0) onJump(nextMatches[0]);
  }

  return {
    open,
    inputRef,
    query,
    caseSensitive,
    matchIndex: matches.length > 0 ? matchIndex % matches.length : 0,
    matchCount: matches.length,
    matchSet,
    activeLine,
    openBar,
    closeBar,
    step,
    setQueryAndJump,
    toggleCase: () => setCaseSensitive((v) => !v),
  };
}

/**
 * In-file code search bar opened with Ctrl+F. Enter / Shift+Enter step through
 * matches; Escape closes the bar and returns focus to the diff review.
 */
export function PrDiffSearchBar({
  inputRef,
  query,
  caseSensitive,
  matchIndex,
  matchCount,
  onQueryChange,
  onToggleCase,
  onStep,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  caseSensitive: boolean;
  matchIndex: number;
  matchCount: number;
  onQueryChange: (value: string) => void;
  onToggleCase: () => void;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
}) {
  return (
    <div
      role="search"
      aria-label="Find in file"
      className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border bg-muted/60 px-2.5 text-xs"
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        placeholder="Find in file…"
        aria-label="Find in file"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          } else if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            onStep(event.shiftKey ? -1 : 1);
          }
        }}
        className="h-6 w-56 rounded border border-input bg-field px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <button
        type="button"
        aria-pressed={caseSensitive}
        title="Match case"
        onClick={onToggleCase}
        className={`h-6 rounded border px-1.5 font-mono text-2xs ${
          caseSensitive
            ? "border-primary bg-primary/15 font-semibold text-link"
            : "border-input bg-field text-muted-foreground hover:bg-accent"
        }`}
      >
        Aa
      </button>
      <span className="min-w-[4.5rem] tabular-nums text-muted-foreground">
        {query ? (matchCount > 0 ? `${matchIndex + 1} / ${matchCount}` : "No matches") : ""}
      </span>
      <button
        type="button"
        disabled={matchCount === 0}
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        onClick={() => onStep(-1)}
        className="inline-flex h-6 w-6 items-center justify-center rounded border border-input bg-field text-muted-foreground hover:bg-accent disabled:opacity-40"
      >
        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        disabled={matchCount === 0}
        aria-label="Next match"
        title="Next match (Enter)"
        onClick={() => onStep(1)}
        className="inline-flex h-6 w-6 items-center justify-center rounded border border-input bg-field text-muted-foreground hover:bg-accent disabled:opacity-40"
      >
        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Close find bar"
        title="Close (Esc)"
        onClick={onClose}
        className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
