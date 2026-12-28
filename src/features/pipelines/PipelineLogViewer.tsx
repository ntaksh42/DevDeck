import { Check, Copy, Search, WrapText } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PreviewBand } from "@/components/PreviewBand";
import { isEditableTarget, isImeComposing } from "@/lib/utils";
import { openExternalUrl } from "@/lib/openExternal";
import { useLatestRef } from "@/lib/useLatestRef";
import { type LogSeverity, logLineSeverity } from "./pipelineLogSeverity";

const LOG_SEVERITY_CLASS: Record<"error" | "warning", string> = {
  error: "bg-red-500/10 text-red-400",
  warning: "text-amber-300",
};

const FOLLOW_THRESHOLD_PX = 24;

function highlight(line: string, query: string, current: boolean): ReactNode {
  if (!query) return line || " ";
  const lower = line.toLowerCase();
  const needle = query.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  let at = lower.indexOf(needle);
  while (at >= 0) {
    if (at > from) parts.push(line.slice(from, at));
    parts.push(
      <mark key={at} className={current ? "bg-orange-400 text-black" : "bg-yellow-300 text-black"}>
        {line.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
    at = lower.indexOf(needle, from);
  }
  if (from < line.length) parts.push(line.slice(from));
  return parts.length > 0 ? parts : line || " ";
}

const TOOL_BUTTON =
  "inline-flex h-5 items-center gap-1 rounded border border-border bg-card px-1.5 text-2xs font-medium normal-case tracking-normal text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring";

// The selected node's log tail: line numbers, search (/), wrap (W), follow,
// copy, and an errors/warnings-only filter. Mount it with a `key` per log so
// per-log state (search, scroll) resets when another node is picked.
export function PipelineLogViewer({
  title,
  defaultWrap = false,
  lines,
  firstLine,
  truncated,
  webUrl,
}: {
  title: string;
  defaultWrap?: boolean;
  lines: string[];
  /** The number of the first of `lines` in the whole log: the tail moves on while the job runs. */
  firstLine: number;
  truncated: boolean;
  webUrl: string;
}) {
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [wrapOverride, setWrap] = useState<boolean>();
  const wrap = wrapOverride ?? defaultWrap;
  const [follow, setFollow] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  /** The line of the current match, by its number: its place in the tail changes. */
  const [matchNo, setMatchNo] = useState(0);
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  /** The first line in view and its distance from the top edge. */
  const held = useRef<{ no: number; top: number } | null>(null);
  /** Where `settle` scrolled to, until its scroll event has come. */
  const settledAt = useRef<number | null>(null);

  const classified = useMemo(
    () => lines.map((line, index) => ({ line, no: firstLine + index, severity: logLineSeverity(line) as LogSeverity })),
    [lines, firstLine],
  );
  const numberWidth = `${String(firstLine + lines.length).length}ch`;
  const issues = useMemo(() => classified.filter((l) => l.severity !== null), [classified]);
  const issueCount = issues.length;
  const shown = errorsOnly ? issues : classified;

  const matches = useMemo(() => {
    if (!query) return [] as number[];
    const needle = query.toLowerCase();
    const found: number[] = [];
    shown.forEach((entry, index) => {
      if (entry.line.toLowerCase().includes(needle)) found.push(index);
    });
    return found;
  }, [shown, query]);
  const atMatch = matches.findIndex((index) => shown[index].no >= matchNo);
  const cursor = atMatch < 0 ? matches.length - 1 : atMatch;
  const currentLine = cursor >= 0 ? matches[cursor] : -1;
  const currentNo = cursor >= 0 ? shown[currentLine].no : -1;

  function notePlace(el: HTMLElement) {
    const row = [...el.querySelectorAll<HTMLElement>("[data-line-no]")].find((line) => line.offsetTop + line.offsetHeight > el.scrollTop);
    held.current = row ? { no: Number(row.dataset.lineNo), top: row.offsetTop - el.scrollTop } : null;
  }

  // Follow the tail: stay pinned to the bottom while `follow` is on. Otherwise
  // keep the lines being read in place, though the tail drops lines above them
  // or they wrap anew.
  function settle() {
    const el = scrollRef.current;
    if (!el) return;
    const from = el.scrollTop;
    if (follow) el.scrollTop = el.scrollHeight;
    else if (held.current) {
      const { no, top } = held.current;
      const row = el.querySelector<HTMLElement>(`[data-line-no="${no}"]`);
      if (row) el.scrollTop = row.offsetTop - top;
      // No longer in the tail: the oldest line left is the closest one.
      else if (no < firstLine) el.scrollTop = 0;
    }
    if (el.scrollTop !== from) settledAt.current = el.scrollTop;
    notePlace(el);
  }
  const latestSettle = useLatestRef(settle);
  useLayoutEffect(() => latestSettle.current(), [shown, follow, firstLine, wrap, latestSettle]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      if (width === el.clientWidth && height === el.clientHeight) return;
      width = el.clientWidth;
      height = el.clientHeight;
      latestSettle.current();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [latestSettle]);

  // Only when the reader searches or steps: a match that leaves the tail makes
  // the next one current, which must not take the view away from what is read.
  const latestMatch = useLatestRef(currentNo);
  useEffect(() => {
    if (latestMatch.current < 0) return;
    scrollRef.current
      ?.querySelector<HTMLElement>(`[data-line-no="${latestMatch.current}"] mark`)
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [matchNo, query, errorsOnly, latestMatch]);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    notePlace(el);
    const own = settledAt.current === el.scrollTop;
    settledAt.current = null;
    // Only the reader's scrolling turns Follow on or off.
    if (!own) setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_THRESHOLD_PX);
  }

  function openSearch() {
    setSearchOpen(true);
    window.setTimeout(() => {
      searchRef.current?.focus();
      searchRef.current?.select();
    }, 0);
  }

  function closeSearch() {
    setSearchOpen(false);
    setQuery("");
    window.setTimeout(() => scrollRef.current?.focus(), 0);
  }

  function step(delta: 1 | -1) {
    if (matches.length === 0) return;
    setFollow(false);
    setMatchNo(shown[matches[(cursor + delta + matches.length) % matches.length]].no);
  }

  function handleKeyDown(event: ReactKeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) return;
    if (event.key === "/") {
      event.preventDefault();
      event.stopPropagation();
      openSearch();
    } else if (event.key.toLowerCase() === "w") {
      event.preventDefault();
      event.stopPropagation();
      setWrap(!wrap);
    }
  }

  async function copyLog() {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be denied; there is nothing useful to show for that.
    }
  }

  return (
    <div className="flex min-h-[18rem] flex-1 flex-col pb-2" onKeyDown={handleKeyDown}>
      <PreviewBand
        action={
          <span className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={searchOpen}
              aria-keyshortcuts="/"
              title="Search the log (/)"
              onClick={() => (searchOpen ? closeSearch() : openSearch())}
              className={`${TOOL_BUTTON} ${searchOpen ? "border-primary/50 bg-primary/15 text-primary" : ""}`}
            >
              <Search className="h-3 w-3" aria-hidden="true" /> Search
            </button>
            <button
              type="button"
              aria-pressed={wrap}
              aria-keyshortcuts="W"
              title="Wrap long lines (W)"
              onClick={() => setWrap(!wrap)}
              className={`${TOOL_BUTTON} ${wrap ? "border-primary/50 bg-primary/15 text-primary" : ""}`}
            >
              <WrapText className="h-3 w-3" aria-hidden="true" /> Wrap
            </button>
            <button
              type="button"
              aria-pressed={follow}
              title="Keep the view on the newest line"
              onClick={() => setFollow((value) => !value)}
              className={`${TOOL_BUTTON} ${follow ? "border-primary/50 bg-primary/15 text-primary" : ""}`}
            >
              Follow
            </button>
            <button type="button" title="Copy the shown log" onClick={() => void copyLog()} className={TOOL_BUTTON}>
              {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </span>
        }
      >
        Log — {title}
      </PreviewBand>

      <div className="flex flex-wrap items-center gap-2 px-3 pb-1 text-2xs text-muted-foreground">
        {searchOpen ? (
          <span className="inline-flex h-6 items-center gap-1.5 rounded border border-primary bg-background px-2 text-foreground">
            <Search className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setMatchNo(0);
              }}
              onKeyDown={(event) => {
                if (isImeComposing(event)) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.stopPropagation();
                  step(event.shiftKey ? -1 : 1);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  closeSearch();
                }
              }}
              placeholder="Search log"
              aria-label="Search log"
              className="w-40 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            />
            <span aria-live="polite">{query ? (matches.length === 0 ? "0" : `${cursor + 1}/${matches.length}`) : ""}</span>
          </span>
        ) : null}
        {truncated ? (
          <>
            <span>Showing last {lines.length} lines.</span>
            <button type="button" onClick={() => openExternalUrl(webUrl)} className="text-link hover:underline">
              Full log in Azure DevOps
            </button>
          </>
        ) : null}
        {issueCount > 0 ? (
          <button
            type="button"
            aria-pressed={errorsOnly}
            onClick={() => setErrorsOnly((value) => !value)}
            className={`ml-auto rounded border px-1.5 py-px font-medium ${
              errorsOnly
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground hover:bg-secondary"
            }`}
          >
            Errors/warnings only ({issueCount})
          </button>
        ) : null}
      </div>

      {/* The lines lie outside the layout: they scroll in the room there is instead of stretching the whole preview. */}
      <div className="relative mx-3 min-h-0 flex-1">
        <div
          ref={scrollRef}
          tabIndex={0}
          onScroll={onScroll}
          aria-label="Log output"
          className="absolute inset-0 overflow-auto rounded bg-zinc-950 py-1 [overflow-anchor:none] font-mono text-2xs leading-relaxed text-zinc-100 outline-none focus:ring-2 focus:ring-ring"
        >
          {shown.length === 0 ? (
            <div className="px-2">{errorsOnly ? "(no error or warning lines)" : "(empty log)"}</div>
          ) : (() => {
            const MAX_DOM_LINES = 1500;
            const windowStart =
              shown.length > MAX_DOM_LINES
                ? currentLine >= 0
                  ? Math.max(0, Math.min(currentLine - Math.floor(MAX_DOM_LINES / 2), shown.length - MAX_DOM_LINES))
                  : shown.length - MAX_DOM_LINES
                : 0;
            const visible = shown.slice(windowStart, windowStart + MAX_DOM_LINES);
            return (
              <>
                {windowStart > 0 ? (
                  <div className="px-2 py-1 text-zinc-400">
                    … {windowStart.toLocaleString()} earlier lines omitted from DOM (use search or copy to inspect all)
                  </div>
                ) : null}
                {visible.map(({ line, no, severity }, offset) => {
                  const index = windowStart + offset;
                  return (
                    <div
                      key={no}
                      data-line-no={no}
                      className={`flex gap-2 px-2 ${wrap ? "" : "min-w-max"} ${severity ? LOG_SEVERITY_CLASS[severity] : ""} ${
                        index === currentLine ? "outline outline-1 outline-orange-400" : ""
                      }`}
                    >
                      <span className="min-w-8 shrink-0 select-none text-right text-zinc-400" style={{ width: numberWidth }}>{no}</span>
                      <span className={wrap ? "min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"}>
                        {highlight(line, query, index === currentLine)}
                      </span>
                    </div>
                  );
                })}
                {windowStart + MAX_DOM_LINES < shown.length ? (
                  <div className="px-2 py-1 text-zinc-400">
                    … {(shown.length - windowStart - MAX_DOM_LINES).toLocaleString()} later lines omitted from DOM
                  </div>
                ) : null}
              </>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
