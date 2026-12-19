import { Fragment, type ReactNode } from "react";
import type { PrThread } from "@/lib/azdoCommands";
import type { DiffLine, DiffSegment } from "./diffModel";

const ROW_BG: Record<DiffLine["kind"], string> = {
  context: "",
  add: "bg-success/10",
  del: "bg-destructive/10",
};
const GUTTER_BG: Record<DiffLine["kind"], string> = {
  context: "bg-muted/60",
  add: "bg-success/15",
  del: "bg-destructive/15",
};
const SIGN: Record<DiffLine["kind"], string> = { context: "", add: "+", del: "−" };

export type LineThreads = Map<number, PrThread[]>;

/** The line a thread is anchored to, as an index into `lines`; null when not found. */
export function threadLineIndex(lines: DiffLine[], thread: PrThread): number | null {
  if (thread.rightLine != null) {
    const index = lines.findIndex((line) => line.kind !== "del" && line.targetLine === thread.rightLine);
    if (index >= 0) return index;
  }
  if (thread.leftLine != null) {
    const index = lines.findIndex((line) => line.kind !== "add" && line.baseLine === thread.leftLine);
    if (index >= 0) return index;
  }
  return null;
}

/** Groups a file's threads by the line they sit on; the rest go to `unplaced`. */
export function placeThreads(lines: DiffLine[], threads: PrThread[]) {
  const byLine: LineThreads = new Map();
  const unplaced: PrThread[] = [];
  for (const thread of threads) {
    const index = threadLineIndex(lines, thread);
    if (index == null) {
      unplaced.push(thread);
      continue;
    }
    byLine.set(index, [...(byLine.get(index) ?? []), thread]);
  }
  return { byLine, unplaced };
}

/**
 * The diff body: rows with line numbers, folded gaps, threads under the line
 * they belong to and the new-comment box under the line being commented on.
 * Keyboard handling lives in the review; this only draws the cursor.
 */
export function PrDiffFileView({
  lines,
  segments,
  expandedGaps,
  onExpandGap,
  cursor,
  onPickLine,
  threadsByLine,
  renderThread,
  composerLine,
  composer,
}: {
  lines: DiffLine[];
  segments: DiffSegment[];
  expandedGaps: ReadonlySet<number>;
  onExpandGap: (id: number) => void;
  cursor: number | null;
  onPickLine: (index: number, comment: boolean) => void;
  threadsByLine: LineThreads;
  renderThread: (thread: PrThread) => ReactNode;
  composerLine: number | null;
  composer: ReactNode;
}) {
  const indexOf = new Map<DiffLine, number>();
  lines.forEach((line, index) => indexOf.set(line, index));

  function row(line: DiffLine) {
    const index = indexOf.get(line) ?? 0;
    const isCursor = cursor === index;
    const threads = threadsByLine.get(index);
    return (
      <Fragment key={index}>
        <div
          data-diff-line={index}
          className={`group flex font-mono text-[0.85rem] leading-[1.6] ${ROW_BG[line.kind]} ${
            isCursor ? "shadow-[inset_3px_0_0_hsl(var(--primary))] ring-1 ring-inset ring-primary/40" : ""
          }`}
          onMouseDown={() => onPickLine(index, false)}
        >
          <span className={`w-12 shrink-0 select-none pr-1.5 text-right text-muted-foreground ${GUTTER_BG[line.kind]}`}>
            {line.baseLine ?? ""}
          </span>
          <span className={`relative w-12 shrink-0 select-none pr-1.5 text-right text-muted-foreground ${GUTTER_BG[line.kind]}`}>
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Comment on line ${line.targetLine ?? line.baseLine}`}
              title="Comment on this line (C)"
              className="absolute left-0.5 top-0.5 hidden h-4 w-4 items-center justify-center rounded bg-primary text-2xs leading-none text-primary-foreground group-hover:flex"
              onMouseDown={(event) => {
                event.stopPropagation();
                onPickLine(index, true);
              }}
            >
              +
            </button>
            {line.targetLine ?? ""}
          </span>
          <span
            aria-hidden="true"
            className={`w-5 shrink-0 select-none text-center font-semibold ${
              line.kind === "add" ? "text-success" : "text-destructive"
            }`}
          >
            {SIGN[line.kind]}
          </span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-all pr-3">{line.text || " "}</span>
        </div>
        {threads?.map((thread) => (
          <div key={thread.id} className="mx-3 my-1.5 max-w-3xl pl-24">
            {renderThread(thread)}
          </div>
        ))}
        {composerLine === index ? <div className="mx-3 my-1.5 max-w-3xl pl-24">{composer}</div> : null}
      </Fragment>
    );
  }

  return (
    <div className="py-1">
      {segments.map((segment, position) => {
        if (segment.kind === "rows" || expandedGaps.has(segment.id)) {
          return <Fragment key={`s${position}`}>{segment.rows.map(row)}</Fragment>;
        }
        return (
          <button
            key={`g${segment.id}`}
            type="button"
            className="flex h-7 w-full items-center gap-2 bg-info/10 px-3 text-left font-mono text-xs text-muted-foreground hover:bg-info/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => onExpandGap(segment.id)}
          >
            <span aria-hidden="true">⋯</span>
            <span className="font-sans text-link">Show {segment.rows.length} unchanged lines</span>
          </button>
        );
      })}
    </div>
  );
}
