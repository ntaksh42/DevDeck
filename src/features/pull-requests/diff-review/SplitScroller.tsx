import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { zoomOf } from "./diffWindow";
import type { SearchHit } from "./PrDiffSearchBar";
import type { DiffLine } from "./diffModel";
import type { ClosedComments } from "./useFileThreads";

/** On the diff body: what is brought into view stops above the bar instead of under it. */
export const SIDEWAYS_ROOM = "[&_:is([data-diff-line],mark,[data-diff-composer],button,textarea)]:scroll-mb-5";
/** Columns kept for what stands after the text: "No newline at end", or the button of closed comments. */
const NO_NEWLINE_COLUMNS = 24;
const CLOSED_COLUMNS = 8;
const KEY_STEP = 40;

// Keep the ASCII fast path for large files. Fallback fonts can give two
// characters in the same Unicode block very different advances.
function columnCounter(font: string, large: boolean) {
  const context = font && typeof CanvasRenderingContext2D !== "undefined"
    ? document.createElement("canvas").getContext("2d") : null;
  if (context) context.font = font;
  const unit = context?.measureText("0").width || 1;
  // Canvas shapes the entire argument on every call. For long files, reuse
  // the font's advances instead of shaping thousands of offscreen lines.
  const widths = new Map<string, number>();
  const advance = (char: string) => {
    if (!context || (char >= " " && char <= "~")) return 1;
    const known = widths.get(char);
    if (known != null) return known;
    const width = context.measureText(char).width / unit;
    widths.set(char, width);
    return width;
  };
  return (text: string) => {
    if (!/[^ -~]/.test(text)) return text.length;
    let columns = 0;
    if (large && context) {
      for (const char of text) columns += char === "\t" ? 4 - (columns % 4) : advance(char);
      return columns;
    }
    for (const [index, part] of text.split("\t").entries()) {
      if (index) columns += 4 - (columns % 4);
      columns += context && /[^ -~]/.test(part) ? context.measureText(part).width / unit : part.length;
    }
    return columns;
  };
}

/**
 * The sideways scroll bar of the split view when long lines are not wrapped.
 * Both halves move together, by the CSS variable `--diff-x` on `rootRef`. Tab
 * to it and use ← / →; Shift + wheel and a sideways wheel work over the code.
 */
export function SplitScroller({ rootRef, lines, ratio, digits, closed, activeHit, caretMoveSeq }: {
  rootRef: RefObject<HTMLDivElement | null>;
  lines: DiffLine[];
  ratio: number;
  /** Width of a line number. */
  digits: string;
  closed?: ClosedComments;
  activeHit: SearchHit | null;
  caretMoveSeq?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [font, setFont] = useState("");
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || !lines.some(line => /[^\t -~]/.test(line.text) ||
      (line.baseText && /[^\t -~]/.test(line.baseText)))) return;
    const measure = () => {
      const style = getComputedStyle(bar);
      setFont(style.fontSize + " " + style.fontFamily);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(bar.firstElementChild!);
    return () => observer.disconnect();
  }, [lines]);
  const columns = useMemo(() => {
    const textColumns = columnCounter(font, lines.length > 1000);
    return lines.reduce((most, line, index) => {
      const after = (line.noNewline ? NO_NEWLINE_COLUMNS : 0) + (closed?.byLine.has(index) ? CLOSED_COLUMNS : 0);
      return Math.max(most, Math.max(textColumns(line.text), line.baseText ? textColumns(line.baseText) : 0) + after);
    }, 0);
  }, [lines, closed, font]);
  /** Whether a line is too long; if not, the bar is no Tab stop. */
  const [overflows, setOverflows] = useState(false);
  const follow = () => rootRef.current?.style.setProperty("--diff-x", `${ref.current?.scrollLeft ?? 0}px`);

  useEffect(() => {
    const root = rootRef.current;
    return () => {
      root?.style.removeProperty("--diff-x");
    };
  }, [rootRef]);

  // Not for the first lines: a new bar is at the start, and setting that lays
  // out the page once for every file drawn on the page of all files.
  const shown = useRef(lines);
  useLayoutEffect(() => {
    if (shown.current === lines) return;
    shown.current = lines;
    if (ref.current) ref.current.scrollLeft = 0;
    rootRef.current?.style.setProperty("--diff-x", "0px");
  }, [lines, rootRef]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (event: WheelEvent) => {
      const bar = ref.current;
      // Ctrl/Cmd + wheel zooms the diff; never also scroll it sideways.
      if (event.ctrlKey || event.metaKey) return;
      // Only over the code: a comment can have parts that scroll sideways themselves.
      if (!bar || !(event.target as Element).closest("[data-diff-line], [data-diff-line-mirror]")) return;
      const delta = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
      if (!event.shiftKey && Math.abs(delta) <= Math.abs(event.deltaY)) return;
      bar.scrollLeft += delta;
    };
    // Passive, or every turn of the wheel would wait for the page before the lines move.
    root.addEventListener("wheel", onWheel, { passive: true });
    return () => root.removeEventListener("wheel", onWheel);
  }, [rootRef]);

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const measure = () => setOverflows(bar.scrollWidth > bar.clientWidth);
    if (typeof ResizeObserver === "undefined") return measure();
    // Measures once by itself, after the page is laid out.
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    if (bar.firstElementChild) observer.observe(bar.firstElementChild);
    return () => observer.disconnect();
  }, []);

  // Another layout or file can take the bar away while it has the focus: the review's keys must go on working.
  useLayoutEffect(() => {
    const bar = ref.current;
    const review = bar?.closest<HTMLElement>('[role="dialog"]');
    return () => { if (bar && document.activeElement === bar) review?.focus({ preventScroll: true }); };
  }, []);

  // A search hit can be to the right of what is shown, and on a line that is only drawn a moment later.
  const revealed = useRef<SearchHit | null>(null);
  useEffect(() => {
    if (activeHit === revealed.current) return;
    if (!activeHit) revealed.current = null;
    const bar = ref.current;
    const mark = activeHit && rootRef.current?.querySelector<HTMLElement>(".diff-code mark[aria-current]");
    const cell = mark?.closest("[data-diff-clip]");
    if (!bar || !mark || !cell) return;
    revealed.current = activeHit;
    const hit = mark.getBoundingClientRect();
    const view = cell.getBoundingClientRect();
    if (hit.left < view.left || hit.right > view.right) bar.scrollLeft += (hit.left - view.left - view.width / 3) / zoomOf(bar);
  });

  const revealedCaret = useRef(caretMoveSeq);
  useLayoutEffect(() => {
    if (caretMoveSeq == null || caretMoveSeq === revealedCaret.current) return;
    revealedCaret.current = caretMoveSeq;
    const bar = ref.current;
    const caret = rootRef.current?.querySelector<HTMLElement>('[data-diff-caret="true"]');
    const cell = caret?.closest<HTMLElement>("[data-diff-clip]");
    if (!bar || !caret || !cell) return;
    const rect = caret.getBoundingClientRect();
    const view = cell.getBoundingClientRect();
    if (view.width <= 0) return;
    const pad = 24;
    if (rect.left < view.left + 2 && bar.scrollLeft > 0) {
      bar.scrollLeft = Math.max(0, bar.scrollLeft - (view.left - rect.left + pad) / zoomOf(bar));
      rootRef.current?.style.setProperty("--diff-x", `${bar.scrollLeft}px`);
    } else if (rect.right > view.right - 2) {
      bar.scrollLeft += (rect.right - view.right + pad) / zoomOf(bar);
      rootRef.current?.style.setProperty("--diff-x", `${bar.scrollLeft}px`);
    }
  }, [caretMoveSeq, rootRef]);

  const narrow = `(100% * ${Math.min(ratio, 1 - ratio)} - ${digits} - 2rem)`;
  return (
    <div
      ref={ref}
      tabIndex={overflows ? 0 : -1}
      role="group"
      aria-label="Scroll code sideways"
      onScroll={follow}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const bar = event.currentTarget;
        const to = { ArrowLeft: bar.scrollLeft - KEY_STEP, ArrowRight: bar.scrollLeft + KEY_STEP, Home: 0, End: bar.scrollWidth }[event.key];
        if (to == null) return;
        // Not left to the browser: its arrow keys glide, and go on gliding after Home.
        event.preventDefault();
        event.stopPropagation();
        bar.scrollLeft = to;
      }}
      className="sticky -bottom-px z-10 overflow-x-auto overflow-y-hidden bg-card focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <div className="h-px" style={{ width: `calc(100% + max(0px, ${columns}ch + 1.5rem - ${narrow}))` }} />
    </div>
  );
}
