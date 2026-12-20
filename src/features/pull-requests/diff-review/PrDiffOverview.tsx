import { useEffect, useMemo, useState, type MouseEvent, type RefObject } from "react";
import { pairSplitRows, type DiffLine } from "./diffModel";

type Block = { start: number; length: number; tone: string };

const TONE: Record<string, string> = {
  add: "bg-success",
  del: "bg-destructive",
  moved: "bg-info",
};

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

/** First and last line currently inside the diff's scroll area. */
function useVisibleLines(scrollRef: RefObject<HTMLDivElement | null>, lines: DiffLine[], split: boolean) {
  const [range, setRange] = useState<{ first: number; last: number } | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      const view = el.getBoundingClientRect();
      let first = Infinity;
      let last = -1;
      for (const row of el.querySelectorAll<HTMLElement>("[data-diff-line]")) {
        const rect = row.getBoundingClientRect();
        if (rect.bottom <= view.top || rect.top >= view.bottom) continue;
        const index = Number(row.dataset.diffLine);
        first = Math.min(first, index);
        last = Math.max(last, index);
      }
      setRange((current) => {
        if (last < 0) return null;
        return current?.first === first && current.last === last ? current : { first, last };
      });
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
  return range;
}

/**
 * A strip beside the diff that maps the whole file, laid out like Azure DevOps'
 * overview ruler: removed lines in the left lane, added lines in the right one,
 * and a box over the part on screen. It also marks comment threads and the
 * cursor. Click it to jump there. It is a mouse shortcut for what N / P /
 * Shift+N already do from the keyboard, so it is hidden from assistive tech.
 */
export function PrDiffOverview({
  lines,
  split,
  moves,
  threadLines,
  cursor,
  scrollRef,
  onJump,
}: {
  lines: DiffLine[];
  split: boolean;
  moves: ReadonlyMap<number, number>;
  threadLines: number[];
  cursor: number | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  onJump: (index: number) => void;
}) {
  const visible = useVisibleLines(scrollRef, lines, split);
  const { rowOf, total, lanes } = useMemo(() => {
    const { rowOf, total } = overviewRows(lines, split);
    const lanes: Record<"del" | "add", Block[]> = { del: [], add: [] };
    lines.forEach((line, index) => {
      if (line.kind === "context") return;
      const tone = moves.has(index) ? "moved" : line.kind;
      const blocks = lanes[line.kind];
      const row = rowOf[index];
      const last = blocks[blocks.length - 1];
      if (last && last.tone === tone && last.start + last.length === row) last.length += 1;
      else blocks.push({ start: row, length: 1, tone });
    });
    return { rowOf, total, lanes };
  }, [lines, split, moves]);
  if (lines.length === 0) return null;
  const at = (row: number) => `${(row / total) * 100}%`;
  const inView = visible && visible.last < lines.length
    ? { start: rowOf[visible.first], end: rowOf[visible.last] + 1 }
    : null;

  function onClick(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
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
      {(["del", "add"] as const).map((lane) => (
        <div key={lane} data-lane={lane} className={`absolute inset-y-0 w-2 ${lane === "del" ? "left-0.5" : "right-0.5"}`}>
          {lanes[lane].map((block) => (
            <span
              key={block.start}
              className={`absolute inset-x-0 min-h-[3px] opacity-80 ${TONE[block.tone]}`}
              style={{ top: at(block.start), height: at(block.length) }}
            />
          ))}
        </div>
      ))}
      {inView ? (
        <span
          data-viewport
          className="absolute inset-x-0 min-h-2 border-y border-foreground/30 bg-foreground/10"
          style={{ top: at(inView.start), height: at(inView.end - inView.start) }}
        />
      ) : null}
      {threadLines.map((index) => (
        <span
          key={`t${index}`}
          className="absolute right-0 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-warning ring-1 ring-card"
          style={{ top: at(rowOf[index]) }}
        />
      ))}
      {cursor != null && cursor < lines.length ? (
        <span className="absolute -left-px right-0 h-0.5 bg-primary" style={{ top: at(rowOf[cursor]) }} />
      ) : null}
    </div>
  );
}
