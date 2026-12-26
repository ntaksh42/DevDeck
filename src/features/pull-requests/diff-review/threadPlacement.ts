import type { PrThread } from "@/lib/azdoCommands";
import type { DiffLine } from "./diffModel";
import { threadHighlightRanges } from "./diffTextSelection";

/** The old file (left of the split view) or the new one (right). */
export type DiffSide = "left" | "right";

export function lineCommentSide(lines: DiffLine[], side: DiffSide): DiffSide {
  return lines.every((line) => line.kind === "del") ||
    (side === "left" && lines.some((line) => line.kind !== "add")) ? "left" : "right";
}

export type LineThreads = Map<number, PrThread[]>;

/** Which file a thread was written on. */
export function threadSide(thread: PrThread): DiffSide {
  return thread.rightLine == null && thread.leftLine != null ? "left" : "right";
}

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

/** Commented column ranges, kept apart per side so an unchanged line marks only its own half. */
export function sideHighlightRanges(lines: DiffLine[], threads: PrThread[]) {
  const on = (side: DiffSide) => threadHighlightRanges(lines, threads.filter((thread) => threadSide(thread) === side));
  return { left: on("left"), right: on("right") };
}

export type SideHighlights = ReturnType<typeof sideHighlightRanges>;
