import { useRef, type RefObject } from "react";
import { changeStarts, type DiffLine } from "./diffModel";
import { anchorOf, locateNote } from "./reviewNotes";
import type { ReviewPrefs } from "./reviewPrefs";
import { fileSection, type PendingDiffJump } from "./useDiffPosition";

/** The settings that move the lines of a file up or down. */
export const MOVES_LINES: ReadonlySet<keyof ReviewPrefs> = new Set([
  "fullFile",
  "split",
  "wrapLines",
  "ignoreWhitespace",
  "allFiles",
  "codeFontSize",
  "codeLineHeight",
]);

/** The cursor's line while it is on screen, else the line in the middle of the pane. */
function lineBeingRead(pane: HTMLElement, path: string, cursor: number | null): number | null {
  const view = pane.getBoundingClientRect();
  const middle = view.top + view.height / 2;
  let read: { line: number; distance: number } | null = null;
  for (const row of (fileSection(pane, path) ?? pane).querySelectorAll<HTMLElement>("[data-diff-line]")) {
    const box = row.getBoundingClientRect();
    if (box.bottom <= view.top || box.top >= view.bottom) continue;
    const line = Number(row.dataset.diffLine);
    if (line === cursor) return line;
    const distance = Math.abs((box.top + box.bottom) / 2 - middle);
    if (!read || distance < read.distance) read = { line, distance };
  }
  return read?.line ?? cursor;
}

/** A pixel offset in Split can land halfway through the same file in Unified.
 * Keep only a line index, under the same revision and whitespace key as the cursor. */
export function useFileReturn(scroll: RefObject<HTMLElement | null>, split: boolean) {
  const places = useRef(new Map<string, { split: boolean; line: number }>());
  function remember(key: string | null, path: string | undefined, cursor: number | null) {
    if (!key || !path || !scroll.current) return;
    const line = lineBeingRead(scroll.current, path, cursor);
    if (line != null) places.current.set(key, { split, line });
  }
  function restore(key: string, path: string): PendingDiffJump | null {
    const saved = places.current.get(key);
    return saved && saved.split !== split ? { kind: "line", path, line: saved.line } : null;
  }
  return { remember, restore };
}

/**
 * The way back to the line being read, for use before the file is laid out
 * anew or replaced by a newer version of itself.
 */
export function jumpBack(pane: HTMLElement | null, path: string | undefined, lines: DiffLine[], cursor: number | null): PendingDiffJump | null {
  // No lines yet, or none at all (an empty file, an image): the file's first change, else its top.
  if (path && lines.length === 0) return { kind: "find", path, keepSelection: true, find: (now) => changeStarts(now)[0] ?? null };
  const read = pane && path ? lineBeingRead(pane, path, cursor) : cursor;
  const anchor = read == null ? null : anchorOf(lines, read, read, "right");
  if (!path || read == null || !anchor) return null;
  return {
    kind: "find",
    path,
    keepSelection: read === cursor,
    find: (now) => {
      if (now.length === 0) return null;
      if (now === lines) return read;
      const same = locateNote(now, anchor);
      if (same != null) return same;
      // The line itself is gone: the one now in its place.
      const next = now.findIndex((line) => ((anchor.side === "left" ? line.baseLine : line.targetLine) ?? 0) >= anchor.line);
      return next >= 0 ? next : now.length - 1;
    },
  };
}
