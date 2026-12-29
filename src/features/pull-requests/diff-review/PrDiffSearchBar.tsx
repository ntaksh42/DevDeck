import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { isImeComposing } from "@/lib/utils";
import type { DiffLine } from "./diffModel";
import { searchPattern, spansOf } from "./searchQuery";

export type SearchHit = { line: number; start: number; end: number };

/** Which side of the diff is searched: both, the old file, or the new one. */
export type SearchScope = "all" | "before" | "after";

const SCOPES: { value: SearchScope; label: string }[] = [
  { value: "all", label: "Both" },
  { value: "before", label: "Before" },
  { value: "after", label: "After" },
];

export function findSearchHits(lines: DiffLine[], query: string, caseSensitive: boolean, scope: SearchScope = "all",
  more: { wholeWord?: boolean; regex?: boolean } = {}): SearchHit[] {
  const pattern = query ? searchPattern(query, { caseSensitive, wholeWord: false, regex: false, ...more }) : null;
  if (!pattern) return [];
  const hits: SearchHit[] = [];
  lines.forEach(({ text, kind }, line) => {
    if (kind === (scope === "before" ? "add" : scope === "after" ? "del" : null)) return;
    for (const span of spansOf(text, pattern)) hits.push({ line, ...span });
  });
  return hits;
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
  const [scope, setScope] = useState<SearchScope>("all");

  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);

  const matches = useMemo(
    () => (open ? findSearchHits(lines, query, caseSensitive, scope, { wholeWord, regex }) : []),
    [open, lines, query, caseSensitive, scope, wholeWord, regex],
  );
  const byLine = useMemo(() => {
    const result = new Map<number, SearchHit[]>();
    for (const hit of matches) {
      const row = result.get(hit.line);
      if (row) row.push(hit);
      else result.set(hit.line, [hit]);
    }
    return result;
  }, [matches]);

  const jumpToFirst = useRef(false);
  useLayoutEffect(() => {
    if (!jumpToFirst.current) return;
    jumpToFirst.current = false;
    if (matches.length) onJump(matches[0].line);
  }, [matches, onJump]);
  /** Another file: the match shown as the first has not been gone to yet. */
  const fresh = useRef(false);
  useLayoutEffect(() => {
    fresh.current = true;
    setMatchIndex(0);
  }, [fileKey]);

  const activeHit = matches.length > 0 ? matches[matchIndex % matches.length] : null;

  /** `text`: the code selected in the diff, searched as it reads. A selection over several lines matches no line. */
  function openBar(text?: unknown) {
    if (typeof text === "string" && text && !text.includes("\n") && (!open || text !== query)) {
      setRegex(false);
      setQueryAndJump(text);
    }
    setOpen(true);
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  }

  /** `keepFocus`: something else is taking the focus. */
  function closeBar(keepFocus?: boolean) {
    setOpen(false);
    if (keepFocus !== true) onReturnFocus();
  }

  function step(delta: 1 | -1) {
    if (matches.length === 0) return;
    const next = fresh.current && delta === 1 ? 0 : (matchIndex + delta + matches.length) % matches.length;
    fresh.current = false;
    setMatchIndex(next);
    onJump(matches[next].line);
  }

  function setQueryAndJump(nextQuery: string) {
    jumpToFirst.current = true;
    fresh.current = false;
    setMatchIndex(0);
    setQuery(nextQuery);
  }

  return {
    open,
    inputRef,
    query,
    caseSensitive,
    scope,
    setScope: (next: SearchScope) => {
      if (next === scope) return;
      setScope(next);
      setQueryAndJump(query);
    },
    matchIndex: matches.length > 0 ? matchIndex % matches.length : 0,
    matchCount: matches.length,
    byLine,
    activeHit,
    openBar,
    closeBar,
    step,
    setQueryAndJump,
    wholeWord,
    regex,
    toggleWholeWord: () => {
      setWholeWord(!wholeWord);
      setQueryAndJump(query);
    },
    toggleRegex: () => {
      setRegex(!regex);
      setQueryAndJump(query);
    },
    toggleCase: () => {
      setCaseSensitive(!caseSensitive);
      setQueryAndJump(query);
    },
  };
}

/** Brings the hit the search is on into view, also inside a long line. */
export function useRevealHit(scrollRef: RefObject<HTMLElement | null>, hit: SearchHit | null, cursor: number | null) {
  useEffect(() => {
    if (!hit) return;
    scrollRef.current?.querySelector<HTMLElement>(".diff-code mark[aria-current]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [scrollRef, hit, cursor]);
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
  scope,
  onScopeChange,
  onQueryChange,
  onToggleCase,
  onStep,
  onClose,
  wholeWord = false,
  regex = false,
  onToggleWholeWord,
  onToggleRegex,
  onSearchAll,
}: {
  wholeWord?: boolean;
  regex?: boolean;
  onToggleWholeWord?: () => void;
  onToggleRegex?: () => void;
  /** Carries the query over to the search of the whole pull request. */
  onSearchAll?: (query: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  caseSensitive: boolean;
  matchIndex: number;
  matchCount: number;
  scope: SearchScope;
  onScopeChange: (scope: SearchScope) => void;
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
        data-key-hints="find"
        value={query}
        placeholder="Find in file…"
        aria-label="Find in file"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (isImeComposing(event) || event.nativeEvent.keyCode === 229) {
            event.stopPropagation();
            return;
          }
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
      {[
        { label: "Whole word", text: "ab", on: wholeWord, run: onToggleWholeWord },
        { label: "Regular expression", text: ".*", on: regex, run: onToggleRegex },
      ].map((option) => option.run ? (
        <button key={option.label} type="button" aria-label={option.label} title={option.label} aria-pressed={option.on} onClick={option.run}
          className={`h-6 rounded border px-1.5 font-mono text-2xs ${option.on ? "border-primary bg-primary/15 font-semibold text-link" : "border-input bg-field text-muted-foreground hover:bg-accent"}`}>
          {option.text}
        </button>
      ) : null)}
      <div role="group" aria-label="Search scope" className="flex overflow-hidden rounded border border-input">
        {SCOPES.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={scope === option.value}
            onClick={() => onScopeChange(option.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              else if (event.key !== "Enter" && event.key !== " ") return;
              else onScopeChange(option.value);
              event.preventDefault();
              event.stopPropagation();
            }}
            className={`h-6 px-1.5 text-2xs ${
              scope === option.value ? "bg-primary/15 font-semibold text-link" : "bg-field text-muted-foreground hover:bg-accent"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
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
      {onSearchAll ? (
        <button type="button" onClick={() => onSearchAll(query)} title="Search in all changed files (Ctrl+Shift+F)"
          className="h-6 rounded border border-input bg-field px-1.5 text-2xs text-link hover:bg-accent">
          Search all files
        </button>
      ) : null}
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
