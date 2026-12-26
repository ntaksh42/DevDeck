import type { ReactNode } from "react";

/** Shorter runs fit any column, so they need no break hints. */
const LONG_RUN = /\S{16,}/;
const NO_BREAKS: number[] = [];

/**
 * Offsets where a wrapped line may break besides spaces: after an opening
 * bracket, dot or comma. Read from the whole line, so the rows stay the same
 * when syntax colors cut the text into pieces.
 */
export function codeBreaks(text: string): number[] {
  if (!LONG_RUN.test(text)) return NO_BREAKS;
  return [...text.matchAll(/[([{.,]+(?=[^\s\d)\]}])/g)].map((match) => match.index + match[0].length);
}

/** `text`, which starts at column `start` of the line, with a <wbr> at each break. Copied text is unchanged. */
export function withBreaks(text: string, start: number, breaks: number[]): ReactNode {
  const inside = breaks.filter((at) => at > start && at <= start + text.length);
  if (inside.length === 0) return text;
  const parts: ReactNode[] = [];
  let from = start;
  for (const at of inside) {
    parts.push(text.slice(from - start, at - start), <wbr key={at} />);
    from = at;
  }
  if (from < start + text.length) parts.push(text.slice(from - start));
  return parts;
}

/** How many characters of a line's first word must stay together on its first row. */
export function firstWordLength(text: string): number {
  const word = /^[\p{L}\p{N}_$]+/u.exec(text)?.[0].length ?? 0;
  return word > 0 && word <= 20 ? word : (text.codePointAt(0) ?? 0) > 0xffff ? 2 : Math.min(1, text.length);
}
