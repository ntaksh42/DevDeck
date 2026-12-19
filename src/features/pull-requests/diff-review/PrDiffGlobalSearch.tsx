import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import type { PrChangedFile, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { buildDiffLines, type DiffLine } from "./diffModel";
import { fileDiffQuery } from "./usePrDiffData";

export type GlobalDiffMatch = {
  path: string;
  lineIndex: number;
  lineNumber: number | null;
  kind: DiffLine["kind"];
  text: string;
  matchStart: number;
  matchLength: number;
};

const MAX_FILES_TO_SCAN = 150;
const MAX_MATCHES = 200;

/** Pure search across pre-built diff lines of multiple PR files. */
export function findGlobalDiffMatches(
  corpus: { path: string; lines: DiffLine[] }[],
  query: string,
  options: { caseSensitive: boolean; changedOnly: boolean; limit?: number },
): { matches: GlobalDiffMatch[]; truncated: boolean } {
  const needle = options.caseSensitive ? query : query.toLowerCase();
  if (!needle) return { matches: [], truncated: false };
  const limit = options.limit ?? MAX_MATCHES;
  const matches: GlobalDiffMatch[] = [];
  for (const entry of corpus) {
    for (let i = 0; i < entry.lines.length; i += 1) {
      const line = entry.lines[i];
      if (options.changedOnly && line.kind === "context") continue;
      const haystack = options.caseSensitive ? line.text : line.text.toLowerCase();
      const at = haystack.indexOf(needle);
      if (at < 0) continue;
      if (matches.length >= limit) return { matches, truncated: true };
      matches.push({
        path: entry.path,
        lineIndex: i,
        lineNumber: line.targetLine ?? line.baseLine,
        kind: line.kind,
        text: line.text,
        matchStart: at,
        matchLength: query.length,
      });
    }
  }
  return { matches, truncated: false };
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
  pr,
  changes,
  files,
  ignoreWhitespace,
  focusSeq,
  onJump,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  changes: PullRequestChanges | undefined;
  files: PrChangedFile[];
  ignoreWhitespace: boolean;
  focusSeq: number;
  onJump: (path: string, lineIndex: number) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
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

  const scannable = useMemo(
    () => files.slice(0, MAX_FILES_TO_SCAN),
    [files],
  );

  const corpusQuery = useQuery({
    queryKey: [
      "prGlobalDiffCorpus",
      pr.organizationId,
      pr.repositoryId,
      pr.pullRequestId,
      changes?.baseCommitId,
      changes?.targetCommitId,
      ignoreWhitespace,
      scannable.map((f) => f.path).join("\n"),
    ],
    enabled: Boolean(changes && scannable.length > 0),
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }) => {
      const out: { path: string; lines: DiffLine[] }[] = [];
      let skipped = files.length > MAX_FILES_TO_SCAN;
      for (let i = 0; i < scannable.length; i += 6) {
        signal.throwIfAborted();
        const batch = await Promise.all(
          scannable.slice(i, i + 6).map(async (file) => {
            try {
              const diff = await queryClient.fetchQuery(fileDiffQuery(pr, changes, file));
              if (diff.baseUnavailableReason || diff.targetUnavailableReason) return null;
              return {
                path: file.path,
                lines: buildDiffLines(diff.baseContent, diff.targetContent, { ignoreWhitespace }),
              };
            } catch {
              skipped = true;
              return null;
            }
          }),
        );
        for (const item of batch) if (item) out.push(item);
      }
      return { corpus: out, skipped };
    },
  });

  const { matches, truncated } = useMemo(
    () =>
      findGlobalDiffMatches(corpusQuery.data?.corpus ?? [], query, {
        caseSensitive,
        changedOnly,
      }),
    [corpusQuery.data?.corpus, query, caseSensitive, changedOnly],
  );

  useEffect(() => {
    setActive(0);
    setLastJumped(null);
  }, [query, caseSensitive, changedOnly]);

  const safeActive = matches.length > 0 ? Math.min(active, matches.length - 1) : 0;

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-global-hit="${safeActive}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [safeActive]);

  function activateHit(index: number) {
    const hit = matches[index];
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

  const fileCount = useMemo(() => new Set(matches.map((m) => m.path)).size, [matches]);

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
        } else if (event.key === "ArrowDown" && matches.length > 0) {
          event.preventDefault();
          setActive((i) => (i + 1) % matches.length);
        } else if (event.key === "ArrowUp" && matches.length > 0) {
          event.preventDefault();
          setActive((i) => (i - 1 + matches.length) % matches.length);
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
            {corpusQuery.isLoading
              ? "Loading…"
              : query
                ? `${matches.length}${truncated ? "+" : ""} in ${fileCount} ${fileCount === 1 ? "file" : "files"}`
                : ""}
          </span>
        </div>
      </div>
      <div ref={listRef} role="listbox" aria-label="PR search results" className="min-h-0 flex-1 overflow-auto">
        {!query ? (
          <p className="p-3 text-muted-foreground">Type to search across all changed files in this PR.</p>
        ) : corpusQuery.isLoading ? (
          <p className="p-3 text-muted-foreground">Indexing changed files…</p>
        ) : matches.length === 0 ? (
          <p className="p-3 text-muted-foreground">No matches found.</p>
        ) : (
          matches.map((hit, index) => {
            const prevPath = index > 0 ? matches[index - 1].path : null;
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
                  data-global-hit={index}
                  onClick={() => activateHit(index)}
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
      {corpusQuery.data?.skipped || truncated ? (
        <p className="border-t border-border px-2.5 py-1 text-2xs text-muted-foreground">
          {truncated ? `Showing first ${MAX_MATCHES} matches.` : `Scanned first ${MAX_FILES_TO_SCAN} files.`}
        </p>
      ) : null}
      <div className="border-t border-border bg-muted/40 px-2.5 py-1.5 text-2xs text-muted-foreground">
        ↑↓ select · Enter jump · Esc close
      </div>
    </aside>
  );
}
