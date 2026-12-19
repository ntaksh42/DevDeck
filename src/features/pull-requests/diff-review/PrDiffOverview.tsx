import type { MouseEvent } from "react";
import type { DiffLine } from "./diffModel";

type Block = { start: number; length: number; tone: string };

const TONE: Record<string, string> = {
  add: "bg-success",
  del: "bg-destructive",
  moved: "bg-info",
};

/**
 * A strip beside the diff that maps the whole file: where lines were added,
 * removed or moved, where comment threads sit and where the cursor is. Click
 * it to jump there. It is a mouse shortcut for what N / P / Shift+N already
 * do from the keyboard, so it is hidden from assistive tech.
 */
export function PrDiffOverview({
  lines,
  moves,
  threadLines,
  cursor,
  onJump,
}: {
  lines: DiffLine[];
  moves: ReadonlyMap<number, number>;
  threadLines: number[];
  cursor: number | null;
  onJump: (index: number) => void;
}) {
  if (lines.length === 0) return null;
  const blocks: Block[] = [];
  lines.forEach((line, index) => {
    if (line.kind === "context") return;
    const tone = moves.has(index) ? "moved" : line.kind;
    const last = blocks[blocks.length - 1];
    if (last && last.tone === tone && last.start + last.length === index) last.length += 1;
    else blocks.push({ start: index, length: 1, tone });
  });
  const at = (index: number) => `${(index / lines.length) * 100}%`;

  function onClick(event: MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / rect.height;
    const target = Math.min(lines.length - 1, Math.max(0, Math.floor(fraction * lines.length)));
    // Snap to the nearest changed block when one is close, so a click lands on the change.
    const near = blocks.reduce<Block | null>((best, block) => {
      const distance = Math.abs(block.start - target);
      return !best || distance < Math.abs(best.start - target) ? block : best;
    }, null);
    onJump(near && Math.abs(near.start - target) <= Math.max(3, lines.length * 0.02) ? near.start : target);
  }

  return (
    <div
      aria-hidden="true"
      title="Overview of this file's changes · click to jump"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="relative w-3.5 shrink-0 cursor-pointer border-l border-border bg-muted/40"
    >
      {blocks.map((block) => (
        <span
          key={block.start}
          className={`absolute left-0.5 right-0.5 min-h-[3px] rounded-sm opacity-80 ${TONE[block.tone]}`}
          style={{ top: at(block.start), height: `${(block.length / lines.length) * 100}%` }}
        />
      ))}
      {threadLines.map((index) => (
        <span
          key={`t${index}`}
          className="absolute right-0 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-warning ring-1 ring-card"
          style={{ top: at(index) }}
        />
      ))}
      {cursor != null ? (
        <span className="absolute -left-px right-0 h-0.5 bg-primary" style={{ top: at(cursor) }} />
      ) : null}
    </div>
  );
}
