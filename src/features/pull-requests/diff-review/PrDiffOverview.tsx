import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { indexBelow } from "./diffWindow";
import { pairSplitRows, type DiffLine } from "./diffModel";

type Block = { start: number; length: number; tone: string };
/** Where a line is drawn, in pixels from the top of the diff. */
type Spot = { top: number; height: number };

const TONE: Record<string, string> = {
  add: "bg-success",
  del: "bg-destructive",
};

/**
 * Marks further apart than this share of the strip are drawn on their own. Closer ones touch
 * anyway, being 3px tall or more, and laying out thousands of them stops the window for seconds.
 */
const MARK_SLOTS = 600;

/** The blocks of a lane, those too close to tell apart joined into one. */
export function joinCloseBlocks(blocks: Block[], total: number): Block[] {
  const joined: Block[] = [];
  for (const block of blocks) {
    const last = joined[joined.length - 1];
    if (last && block.start - last.start - last.length < total / MARK_SLOTS) last.length = block.start + block.length - last.start;
    else joined.push({ ...block });
  }
  return joined;
}

/** Row of each line on screen: the split view puts a removed and an added line on one row. */
export function overviewRows(lines: DiffLine[], split: boolean): { rowOf: number[]; total: number } {
  if (!split) return { rowOf: lines.map((_, index) => index), total: lines.length };
  const indexOf = new Map(lines.map((line, index) => [line, index]));
  const rowOf = new Array<number>(lines.length).fill(0);
  const pairs = pairSplitRows(lines);
  pairs.forEach((pair, row) => {
    for (const line of [pair.left, pair.right]) if (line) rowOf[indexOf.get(line)!] = row;
  });
  return { rowOf, total: pairs.length };
}

/**
 * First and last line currently inside the diff's scroll area, and, when the
 * whole diff fits in it, where each line is drawn.
 */
function useVisibleLines(scrollRef: RefObject<HTMLDivElement | null>, lines: DiffLine[], split: boolean) {
  const [range, setRange] = useState<{ lines: DiffLine[]; first: number; last: number; spots: Map<number, Spot> | null } | null>(null);
  const shown = useRef<{ lines: DiffLine[]; places: string } | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      const view = el.getBoundingClientRect();
      let first = Infinity;
      let last = -1;
      const spots = el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 1 ? new Map<number, Spot>() : null;
      const rows = el.querySelectorAll<HTMLElement>("[data-diff-line]");
      for (let at = indexBelow(rows, view.top); at < rows.length; at += 1) {
        const row = rows[at];
        const rect = row.getBoundingClientRect();
        if (rect.top >= view.bottom) break;
        const index = Number(row.dataset.diffLine);
        first = Math.min(first, index);
        last = Math.max(last, index);
        spots?.set(index, { top: rect.top - view.top, height: rect.height });
      }
      const places = JSON.stringify([first, last, spots && [...spots].map(([index, spot]) => [index, Math.round(spot.top), Math.round(spot.height)])]);
      if (shown.current?.lines === lines && shown.current.places === places) return;
      shown.current = { lines, places };
      setRange(last < 0 ? null : { lines, first, last, spots });
    };
    // Measured a frame later, after a long diff has rendered the rows scrolled into view.
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    schedule();
    el.addEventListener("scroll", schedule, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    for (const target of [el, ...el.children]) observer?.observe(target);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", schedule);
      observer?.disconnect();
    };
  }, [scrollRef, lines, split]);
  // Places measured on another file say nothing about this one.
  return range?.lines === lines ? range : null;
}

/**
 * A strip beside the diff that maps the whole file, laid out like Azure DevOps'
 * overview ruler: removed lines in the left lane, added lines in the right one,
 * and a box over the part on screen. A diff that fits on screen has its marks
 * beside the lines themselves instead of stretched over the strip. It also marks comment threads and the
 * cursor. Click it to jump there. It is a mouse shortcut for what N / P /
 * Shift+N already do from the keyboard, so it is hidden from assistive tech.
 */
export function PrDiffOverview({
  lines,
  split,
  threadLines,
  cursor,
  scrollRef,
  onJump,
}: {
  lines: DiffLine[];
  split: boolean;
  threadLines: number[];
  cursor: number | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  onJump: (index: number) => void;
}) {
  const visible = useVisibleLines(scrollRef, lines, split);
  const spots = visible?.spots ?? null;
  const { rowOf, total, lanes } = useMemo(() => {
    const { rowOf, total } = overviewRows(lines, split);
    const lanes: Record<"del" | "add", Block[]> = { del: [], add: [] };
    lines.forEach((line, index) => {
      if (line.kind === "context") return;
      const tone = line.kind;
      const blocks = lanes[line.kind];
      const spot = spots?.get(index);
      if (spots && !spot) return;
      const start = spot ? spot.top : rowOf[index];
      const length = spot ? spot.height : 1;
      const last = blocks[blocks.length - 1];
      if (last && last.tone === tone && Math.abs(last.start + last.length - start) < 0.6) last.length = start + length - last.start;
      else blocks.push({ start, length, tone });
    });
    return { rowOf, total, lanes };
  }, [lines, split, spots]);
  // Drawn once per file: only the box over the part on screen changes with every scrolled line.
  const marks = useMemo(() => {
    const at = (row: number) => (spots ? `${row}px` : `${(row / total) * 100}%`);
    return (["del", "add"] as const).map((lane) => (
      <div key={lane} data-lane={lane} className={`absolute inset-y-0 w-2 ${lane === "del" ? "left-0.5" : "right-0.5"}`}>
        {(spots ? lanes[lane] : joinCloseBlocks(lanes[lane], total)).map((block) => (
          <span
            key={block.start}
            className={`absolute inset-x-0 min-h-[3px] opacity-80 ${TONE[block.tone]}`}
            style={{ top: at(block.start), height: at(block.length) }}
          />
        ))}
      </div>
    ));
  }, [lanes, spots, total]);
  if (lines.length === 0) return null;
  const at = (row: number) => (spots ? `${row}px` : `${(row / total) * 100}%`);
  // Nothing to point at while the line is folded away.
  const drawn = (index: number) => !spots || spots.has(index);
  const topOf = (index: number) => at(spots ? spots.get(index)!.top : rowOf[index]);
  const inView = visible && !spots
    ? { start: rowOf[visible.first], end: rowOf[visible.last] + 1 }
    : null;

  function onClick(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (spots) {
      const y = event.clientY - rect.top;
      const away = ({ top, height }: Spot) => Math.max(top - y, y - top - height, 0);
      const [nearest] = [...spots].sort((a, b) => away(a[1]) - away(b[1]));
      // A measured range exists only when at least one row is visible.
      onJump(nearest[0]);
      return;
    }
    const fraction = (event.clientY - rect.top) / rect.height;
    const target = Math.min(total - 1, Math.max(0, Math.floor(fraction * total)));
    // Snap to the nearest changed block when one is close, so a click lands on the change.
    const near = [...lanes.del, ...lanes.add].reduce<Block | null>((best, block) => {
      const distance = Math.abs(block.start - target);
      return !best || distance < Math.abs(best.start - target) ? block : best;
    }, null);
    const row = near && Math.abs(near.start - target) <= Math.max(3, total * 0.02) ? near.start : target;
    onJump(Math.max(0, rowOf.indexOf(row)));
  }

  return (
    <div
      aria-hidden="true"
      data-diff-overview
      title="Overview of this file's changes · click to jump"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="relative w-5 shrink-0 cursor-pointer border-l border-border bg-muted/40"
    >
      {marks}
      {inView ? (
        <span
          data-viewport
          className="absolute inset-x-0 min-h-2 border-y border-foreground/30 bg-foreground/10"
          style={{ top: at(inView.start), height: at(inView.end - inView.start) }}
        />
      ) : null}
      {threadLines.filter(drawn).map((index) => (
        <span
          key={`t${index}`}
          className="absolute right-0 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-warning ring-1 ring-card"
          style={{ top: topOf(index) }}
        />
      ))}
      {cursor != null && cursor < lines.length && drawn(cursor) ? (
        <span className="absolute -left-px right-0 h-0.5 bg-primary" style={{ top: topOf(cursor) }} />
      ) : null}
    </div>
  );
}
