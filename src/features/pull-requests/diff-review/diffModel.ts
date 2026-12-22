import { diffWordsWithSpace } from "diff";
import { matchLines } from "./matchLines";
import { pairSplitRows } from "./splitPairs";

export { pairSplitRows, type SplitRow } from "./splitPairs";

export type DiffLineKind = "context" | "add" | "del";

export type DiffLine = {
  kind: DiffLineKind;
  /** 1-based line in the base (old) file; null for an added line. */
  baseLine: number | null;
  /** 1-based line in the target (new) file; null for a removed line. */
  targetLine: number | null;
  text: string;
  /** The old file's text of an unchanged line, when it differs in ignored whitespace. */
  baseText?: string;
  /** The file ends here without a newline, unlike its other side. */
  noNewline?: true;
};

/** A line as the old file has it. */
export const oldText = (line: DiffLine) => line.baseText ?? line.text;

/** Whitespace to leave out of the comparison: none, at both ends of a line (`true`), or everywhere. */
export type WhitespaceMode = boolean | "all";

/** A run of rows shown, or a run of unchanged rows folded away. */
export type DiffSegment =
  | { kind: "rows"; rows: DiffLine[] }
  /** `id` is the index of its first line, so it stays the same when other gaps come and go. */
  | { kind: "gap"; id: number; rows: DiffLine[] };

export type DiffStats = { added: number; removed: number };

/**
 * Collapses CRLF and lone CR line endings to LF, so a file whose line endings
 * changed does not show every line as changed.
 */
function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

function splitLines(value: string): string[] {
  if (value === "") return [];
  const lines = value.split("\n");
  // A trailing newline leaves an empty element that is not a real line.
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** True when the two sides differ only in their line endings. */
export function isLineEndingOnlyChange(base: string | null, target: string | null): boolean {
  if (base == null || target == null || base === target) return false;
  return normalizeNewlines(base) === normalizeNewlines(target);
}

const endsWithoutNewline = (text: string) => text !== "" && !text.endsWith("\n");

/** What each line is compared by. */
function lineKeys(lines: string[], ignoreWhitespace: WhitespaceMode, markLast: boolean): string[] {
  if (ignoreWhitespace) return lines.map((line) => (ignoreWhitespace === "all" ? line.replace(/\s+/g, "") : line.trim()));
  return markLast ? [...lines.slice(0, -1), `${lines[lines.length - 1]}\n`] : lines;
}

/** Line-by-line diff of two file versions; a missing side counts as empty. */
export function buildDiffLines(
  base: string | null,
  target: string | null,
  options: { ignoreWhitespace?: WhitespaceMode } = {},
): DiffLine[] {
  const old = normalizeNewlines(base ?? "");
  const current = normalizeNewlines(target ?? "");
  const oldLines = splitLines(old);
  const newLines = splitLines(current);
  const mode = options.ignoreWhitespace ?? false;
  // A last line without a newline is not the same as one with it. When neither side has
  // one, a line added at the end leaves the line above it unchanged.
  const endsDiffer = old !== "" && current !== "" && endsWithoutNewline(old) !== endsWithoutNewline(current);
  const out: DiffLine[] = [];
  let left = 0;
  let right = 0;
  const changesUpTo = (oldEnd: number, newEnd: number) => {
    while (left < oldEnd) out.push({ kind: "del", baseLine: left + 1, targetLine: null, text: oldLines[left++] });
    while (right < newEnd) out.push({ kind: "add", baseLine: null, targetLine: right + 1, text: newLines[right++] });
  };
  for (const [oldAt, newAt] of matchLines(
    lineKeys(oldLines, mode, endsDiffer && endsWithoutNewline(old)),
    lineKeys(newLines, mode, endsDiffer && endsWithoutNewline(current)),
  )) {
    changesUpTo(oldAt, newAt);
    const before = oldLines[left++];
    const text = newLines[right++];
    out.push({ kind: "context", baseLine: left, targetLine: right, text, ...(before !== text ? { baseText: before } : {}) });
  }
  changesUpTo(oldLines.length, newLines.length);
  // Otherwise the last line shows as removed and added with the same text.
  if (endsDiffer) {
    const kind = endsWithoutNewline(old) ? "del" : "add";
    const last = out.filter((line) => line.kind === kind).pop();
    if (last && (kind === "del" ? last.baseLine === oldLines.length : last.targetLine === newLines.length)) last.noNewline = true;
  }
  return out;
}

export function diffStats(lines: DiffLine[]): DiffStats {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === "add") added += 1;
    else if (line.kind === "del") removed += 1;
  }
  return { added, removed };
}

/**
 * Splits the lines into what is shown and what is folded: changed lines plus
 * `context` unchanged lines around them stay visible, as do the `keep`
 * indexes (lines that carry a comment). Runs of more than `minGap` hidden
 * lines fold into a gap the reader can expand; shorter runs are just shown.
 */
export function buildSegments(
  lines: DiffLine[],
  options: { context?: number; keep?: ReadonlySet<number>; minGap?: number } = {},
): DiffSegment[] {
  const context = options.context ?? 3;
  const minGap = options.minGap ?? 4;
  const visible = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.kind === "context" && !options.keep?.has(index)) return;
    const from = Math.max(0, index - context);
    const to = Math.min(lines.length - 1, index + context);
    for (let i = from; i <= to; i += 1) visible[i] = true;
  });

  const segments: DiffSegment[] = [];
  let index = 0;
  while (index < lines.length) {
    const shown = visible[index];
    let end = index;
    while (end < lines.length && visible[end] === shown) end += 1;
    const rows = lines.slice(index, end);
    const previous = segments[segments.length - 1];
    if (shown || rows.length < minGap) {
      if (previous?.kind === "rows") {
        for (const row of rows) previous.rows.push(row);
      } else segments.push({ kind: "rows", rows });
    } else {
      segments.push({ kind: "gap", id: index, rows });
    }
    index = end;
  }
  return segments;
}

/** Indexes (into `lines`) where each run of changed lines starts. */
export function changeStarts(lines: DiffLine[]): number[] {
  const starts: number[] = [];
  lines.forEach((line, index) => {
    if (line.kind === "context") return;
    if (index === 0 || lines[index - 1].kind === "context") starts.push(index);
  });
  return starts;
}

/**
 * Joins marks separated by at most two characters, so a reworded phrase (and
 * Japanese text, which compares character by character) reads as one change
 * instead of scattered letters.
 */
export function joinNearby(ranges: [number, number][], gap = 2): [number, number][] {
  const joined: [number, number][] = [];
  for (const range of ranges) {
    const last = joined[joined.length - 1];
    if (last && range[0] - last[1] <= gap) last[1] = Math.max(last[1], range[1]);
    else joined.push([range[0], range[1]]);
  }
  return joined;
}

/** Below this share of unchanged characters a pair is a rewrite: no in-line marks. */
const MIN_SHARED = 0.5;

/**
 * Character ranges that actually changed inside each removed / added line
 * that pairs with one on the other side (as the split view pairs them), keyed
 * by index into `lines`. Words are compared, so a renamed identifier lights up
 * whole rather than letter by letter.
 */
export function intralineChanges(lines: DiffLine[]): Map<number, [number, number][]> {
  const result = new Map<number, [number, number][]>();
  const indexOf = new Map<DiffLine, number>();
  lines.forEach((line, index) => indexOf.set(line, index));
  for (const { left, right } of pairSplitRows(lines)) {
    if (!left || !right || left === right) continue;
    // A minified file can be a single enormous line. Keep both full lines
    // visible even when finding word-level highlights is too expensive.
    const parts = diffWordsWithSpace(left.text, right.text, { maxEditLength: 1024 });
    if (!parts) continue;
    const shared = parts.filter((part) => !part.added && !part.removed).reduce((sum, part) => sum + part.value.trim().length, 0);
    // Measured against the shorter line, so a line that only grew still gets marks.
    const shorter = Math.min(left.text.trim().length, right.text.trim().length);
    if (shorter === 0 || shared / shorter < MIN_SHARED) continue;
    const oldRanges: [number, number][] = [];
    const newRanges: [number, number][] = [];
    let oldAt = 0;
    let newAt = 0;
    for (const part of parts) {
      const length = part.value.length;
      if (part.removed) {
        oldRanges.push([oldAt, oldAt + length]);
        oldAt += length;
      } else if (part.added) {
        newRanges.push([newAt, newAt + length]);
        newAt += length;
      } else {
        oldAt += length;
        newAt += length;
      }
    }
    result.set(indexOf.get(left)!, joinNearby(oldRanges));
    result.set(indexOf.get(right)!, joinNearby(newRanges));
  }
  return result;
}

const DECLARATION =
  /^\s*(?:export\s+|public\s+|private\s+|protected\s+|internal\s+|static\s+|async\s+|abstract\s+|override\s+|virtual\s+|sealed\s+|partial\s+|default\s+)*(?:function|class|interface|record|struct|enum|namespace|module|def|fn|func|impl|trait|type|(?:const|let|var)\s+\w+\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>|(?<=export\s+)(?:const|let|var)\s+\w+|[\w<>[\],.?]+\s+\w+\s*\()/;

const indentOf = (text: string) => (/^[ \t]*/.exec(text)?.[0] ?? "").replace(/\t/g, "    ").length;
const NOT_DECLARATION = /^\s*(?:return|if|for|foreach|while|switch|else|new|throw|await|yield|using|var\s+\w+\s*=(?!.*=>))\b/;

/** A line that belongs to the declaration above it, or stands outside the indentation (labels, comments, directives). */
const CONTINUES = /^\s*(?:[{#*]|\/[/*]|\)|[}\]>].*[{:]\s*$|where\b|\w+:\s*$)/;

export type DeclarationEntry = {
  text: string;
  lineIndex: number;
  lineNumber: number | null;
};

/**
 * Like `enclosingDeclaration`, also returning the declaration's index in `lines`
 * and its target/base line number so sticky headers can jump back to it.
 */
export function enclosingDeclarationEntry(
  lines: DiffLine[],
  index: number,
  language: string | null,
): DeclarationEntry | null {
  if (!language || index < 0) return null;
  let nextIndex = index + 1;
  while (nextIndex < lines.length && !lines[nextIndex].text.trim()) nextIndex++;
  const next = lines[nextIndex];
  if (language === "markdown") {
    for (let i = Math.min(index, lines.length - 1); i >= 0; i -= 1) {
      if (lines[i].kind !== "del" && /^#{1,6}\s/.test(lines[i].text)) {
        return { text: lines[i].text.trim(), lineIndex: i, lineNumber: lines[i].targetLine ?? lines[i].baseLine };
      }
    }
    return null;
  }
  if (!next) return null;
  let limit = indentOf(next.text);
  for (let i = Math.min(index, lines.length - 1); i >= 0 && limit > 0; i -= 1) {
    const text = lines[i].text;
    if (lines[i].kind === "del" || text.trim() === "") continue;
    if (indentOf(text) >= limit) continue;
    if (DECLARATION.test(text) && !NOT_DECLARATION.test(text)) {
      return {
        text: text.trim().replace(/\s*\{\s*$/, ""),
        lineIndex: i,
        lineNumber: lines[i].targetLine ?? lines[i].baseLine,
      };
    }
    // Whatever is above and as deep as this line has already ended.
    if (!CONTINUES.test(text)) limit = indentOf(text);
  }
  return null;
}

/**
 * The declaration (function, class, method…) that encloses the line after
 * `index`, as git shows after `@@`, so a folded gap says which code it hides.
 * A candidate counts only if it is indented less than that next line, so a
 * function that already ended is not named. Markdown files use the nearest
 * heading. Null when nothing fits or the file is not code.
 */
export function enclosingDeclaration(lines: DiffLine[], index: number, language: string | null): string | null {
  return enclosingDeclarationEntry(lines, index, language)?.text ?? null;
}

/** Columns of leading whitespace, a tab counting as 4 (the view's tab size). */
function leadColumns(text: string): number {
  const lead = /^[ \t]*/.exec(text)?.[0] ?? "";
  return [...lead].reduce((sum, char) => sum + (char === "\t" ? 4 : 1), 0);
}

/**
 * Indent guides, as in VS Code: the file's indent step (2 or 4 columns, or 4
 * for tabs) and how many guide lines each row gets. Blank rows take the
 * smaller level of the rows around them so the lines run through them.
 */
export function indentGuides(lines: DiffLine[]): { unit: number; levels: number[] } {
  const columns = lines.map((line) => (line.text.trim() === "" ? null : leadColumns(line.text)));
  const steps = columns.filter((value): value is number => value != null && value > 0);
  const usesTabs = lines.some((line) => line.text.startsWith("\t"));
  // Most lines decide: a few odd lines (aligned continuations, doc comments)
  // must not halve the step of a four-space file.
  const multiplesOfFour = steps.filter((value) => value % 4 === 0).length;
  const unit = usesTabs || steps.length === 0 || multiplesOfFour >= steps.length * 0.8 ? 4 : 2;
  const levels = columns.map((value) => (value == null ? -1 : Math.floor(value / unit)));
  for (let i = 0; i < levels.length; i += 1) {
    if (levels[i] !== -1) continue;
    let after = i + 1;
    while (after < levels.length && levels[after] === -1) after += 1;
    levels.fill(Math.min(levels[i - 1] ?? 0, levels[after] ?? 0), i, after);
    i = after - 1;
  }
  return { unit, levels };
}
