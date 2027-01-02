import type { CaretAnchor } from "./diffCaret";
import { activeLineText, stepCaretOffset } from "./diffCaret";
import type { DiffLine } from "./diffModel";
import type { CodeTextSelection } from "./diffTextSelection";
import { halfOf } from "./splitPairs";
import type { DiffSide } from "./threadPlacement";

export type CaretUnit = "char" | "word";

/** VS Code's default word separators, and the Japanese punctuation. */
const SEPARATORS = "`~!@#$%^&*()\\-=+[{\\]}\\\\|;:'\",.<>/?、。，．・：；！？「」『』（）【】〈〉《》…〜";
const RUNS = new RegExp(`([${SEPARATORS}]+)|[^\\s${SEPARATORS}]+`, "g");
const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/;

type WordRun = { start: number; end: number; separator: boolean };
type Segmenter = { segment(text: string): Iterable<{ segment: string; index: number }> };

let segmenter: Segmenter | null | undefined;
/** Splits Japanese, which has no spaces, into the words a double-click selects. */
function japaneseWords(text: string): { segment: string; index: number }[] {
  if (segmenter === undefined) {
    const Create = (Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: "word" }) => Segmenter }).Segmenter;
    segmenter = Create ? new Create("ja", { granularity: "word" }) : null;
  }
  return segmenter ? [...segmenter.segment(text)] : [{ segment: text, index: 0 }];
}

function wordRuns(text: string): WordRun[] {
  return [...text.matchAll(RUNS)].flatMap((match) => {
    const start = match.index!;
    if (match[1] || !JAPANESE.test(match[0])) return [{ start, end: start + match[0].length, separator: !!match[1] }];
    return japaneseWords(match[0]).map(({ segment, index }) => ({ start: start + index, end: start + index + segment.length, separator: false }));
  });
}

/**
 * Where Ctrl+→ (the end of a word) or Ctrl+← (the start of one) goes within a line, as in VS Code:
 * going right skips a single remaining separator touching the word after it (`WordEnd`);
 * going left skips a single remaining separator touching the word before it (`WordStartFast`).
 */
export function wordOffset(text: string, offset: number, direction: 1 | -1): number {
  const runs = wordRuns(text);
  if (direction === 1) {
    const at = runs.findIndex((run) => run.end > offset);
    if (at < 0) return text.length;
    const run = runs[at];
    const skip = run.separator && run.end - Math.max(run.start, offset) === 1 &&
      runs[at + 1]?.start === run.end && !runs[at + 1].separator;
    return runs[skip ? at + 1 : at].end;
  }
  let at = runs.length - 1;
  while (at >= 0 && runs[at].start >= offset) at -= 1;
  if (at < 0) return 0;
  const run = runs[at];
  const skip = run.separator && Math.min(run.end, offset) - run.start === 1 &&
    runs[at - 1]?.end === run.start && !runs[at - 1].separator;
  return skip ? runs[at - 1].start : run.start;
}

/** Home: the first character that is not a space, or the start of the line when already there. */
export function homeOffset(text: string, offset: number): number {
  const lead = text.length - text.trimStart().length;
  const first = lead === text.length ? 0 : lead;
  return offset === first ? 0 : first;
}

/** The next line the caret can be on: any in one column, and in the split view one of the same half. */
export function nextCaretLine(lines: DiffLine[], from: number, direction: 1 | -1, split: boolean, side: DiffSide): number | null {
  const half = halfOf(lines[from], side);
  for (let at = from + direction; at >= 0 && at < lines.length; at += direction) {
    if (!split || halfOf(lines[at], half) === half) return at;
  }
  return null;
}

/** ← / → by a character or a word, going on into the line before or after. */
export function stepCaret(
  lines: DiffLine[], from: CaretAnchor, direction: 1 | -1, unit: CaretUnit, split: boolean, side: DiffSide,
): CaretAnchor {
  const half = split ? halfOf(lines[from.line], side) : side;
  const textAt = (line: number) => activeLineText(lines[line], split, half);
  const text = textAt(from.line);
  const move = (value: string, offset: number) => (unit === "word" ? wordOffset(value, offset, direction) : stepCaretOffset(value, offset, direction));
  if (direction === 1 ? from.col < text.length : from.col > 0) return { line: from.line, col: move(text, from.col) };
  const line = nextCaretLine(lines, from.line, direction, split, side);
  if (line == null) return from;
  const edge = direction === 1 ? 0 : textAt(line).length;
  return { line, col: unit === "word" ? move(textAt(line), edge) : edge };
}

/**
 * The selection as a comment, a link or a question means it: one that ends before the first
 * character of a line has nothing of that line, so it ends with the line above.
 */
export function withoutEmptyEnd(lines: DiffLine[], selection: CodeTextSelection | null, split: boolean): CodeTextSelection | null {
  if (!selection || selection.endOffset !== 1 || selection.endIndex <= selection.startIndex) return selection;
  const side = selection.side ?? "right";
  const end = nextCaretLine(lines, selection.endIndex, -1, split, side);
  if (end == null || end < selection.startIndex) return selection;
  return { ...selection, endIndex: end, endOffset: activeLineText(lines[end], split, side).length + 1 };
}
