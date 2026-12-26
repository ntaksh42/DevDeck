/** The one set of matching rules of the file filter, Go to file and the searches in the code. */

export type ParsedSearch = { terms: string[]; excludes: string[]; line: number | null };

/** Words that must all match, `!word` / `-word` that must not, and a trailing `:42`. */
export function parseSearch(input: string): ParsedSearch {
  const terms: string[] = [];
  const excludes: string[] = [];
  let line: number | null = null;
  for (const word of input.replace(/\\/g, "/").toLowerCase().split(/\s+/)) {
    const [, text, number] = /^(.*?)(?::(\d+))?$/.exec(word)!;
    if (number) line = Number(number);
    if (!text) continue;
    if (!/^[!-]/.test(text)) terms.push(text);
    else if (text.length > 1) excludes.push(text.slice(1));
  }
  return { terms, excludes, line };
}

const isGlob = (term: string) => /[*?]/.test(term);
const globs = new Map<string, RegExp>();

/** `*` stays inside one folder, `**` crosses them. Without a `/` the glob is about the file name, with a leading one it starts at the root. */
function globMatches(path: string, glob: string): boolean {
  let pattern = globs.get(glob);
  if (!pattern) {
    const body = glob.replace(/^\//, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?|\*|\?/g, (token) =>
      token === "?" ? "[^/]" : token === "*" ? "[^/]*" : token === "**" ? ".*" : "(?:.*/)?");
    pattern = new RegExp(`${glob.startsWith("/") ? "^/?" : "(?:^|/)"}${body}$`, "iu");
    globs.set(glob, pattern);
  }
  return pattern.test(glob.includes("/") ? path : path.slice(path.lastIndexOf("/") + 1));
}

/** Comma-separated globs; `!glob` excludes. */
export function matchesGlobs(path: string, input: string): boolean {
  const all = input.split(",").map((glob) => glob.trim().replace(/\\/g, "/")).filter(Boolean);
  const include = all.filter((glob) => !glob.startsWith("!"));
  const exclude = all.filter((glob) => glob.startsWith("!") && glob.length > 1).map((glob) => glob.slice(1));
  return (include.length === 0 || include.some((glob) => globMatches(path, glob))) && !exclude.some((glob) => globMatches(path, glob));
}

/** How well one word matches: 4 the name, 3 part of the name, 2 part of the path, 1 scattered letters. */
type Hit = { tier: number; score: number; ranges: number[] };

const span = (from: number, length: number) => Array.from({ length }, (_, index) => from + index);

function scattered(path: string, term: string, from: number): number[] | null {
  const ranges: number[] = [];
  let at = from;
  for (const char of term) {
    const found = path.indexOf(char, at);
    if (found < 0) return null;
    ranges.push(found);
    at = found + 1;
  }
  return ranges;
}

function matchTerm(path: string, term: string): Hit | null {
  const nameStart = path.lastIndexOf("/") + 1;
  const name = path.slice(nameStart);
  if (isGlob(term)) return globMatches(path, term) ? { tier: 3, score: 3000, ranges: [] } : null;
  const inName = name.indexOf(term);
  if (inName >= 0) {
    const stem = name.slice(0, name.lastIndexOf(".") > 0 ? name.lastIndexOf(".") : name.length);
    const exact = name === term || stem === term;
    return { tier: exact ? 4 : 3, score: (exact ? 4000 : 3000) - inName * 10 - name.length, ranges: span(nameStart + inName, term.length) };
  }
  const inPath = path.indexOf(term);
  if (inPath >= 0) return { tier: 2, score: 2000 - inPath, ranges: span(inPath, term.length) };
  // Scattered letters: those of the name before the first ones of the path.
  const ranges = scattered(path, term, nameStart) ?? scattered(path, term, 0);
  if (!ranges) return null;
  const score = ranges.reduce((sum, at, index) => sum + (at === ranges[index - 1] + 1 ? 5 : 1) + (at >= nameStart ? 2 : 0), 0);
  return { tier: 1, score, ranges };
}

export type FileMatch = {
  score: number;
  /** Indexes in `path` of the matched characters. */
  ranges: number[];
  /** Some word was found only in the path the file had before the rename. */
  viaOriginal: boolean;
  /** Only scattered letters matched. */
  weak: boolean;
};

export function matchFile(file: { path: string; originalPath?: string | null }, query: ParsedSearch): FileMatch | null {
  const path = file.path.toLowerCase();
  const original = file.originalPath?.toLowerCase();
  if (query.excludes.some((term) => (isGlob(term) ? globMatches(path, term) : path.includes(term)))) return null;
  let score = 0;
  let viaOriginal = false;
  let weak = false;
  const ranges = new Set<number>();
  for (const term of query.terms) {
    let hit = matchTerm(path, term);
    if ((!hit || hit.tier === 1) && original) {
      const before = matchTerm(original, term);
      if (before && before.tier > 1) {
        hit = { ...before, ranges: [] };
        viaOriginal = true;
      }
    }
    if (!hit) return null;
    score += hit.score;
    weak ||= hit.tier === 1;
    hit.ranges.forEach((at) => ranges.add(at));
  }
  return { score, ranges: [...ranges].sort((a, b) => a - b), viaOriginal, weak };
}

export type TextSearchOptions = { caseSensitive: boolean; wholeWord: boolean; regex: boolean };

/**
 * Whether a repeated group has variable-length terms or alternatives, at any depth: `((a+))+`.
 * Up to twice is fine, `(a+){2}` is only `a+a+`, but not again around that: each level doubles the repeats.
 * Short terms such as `a?` or `\d{1,2}` have few ways to match, so they may be doubled once more.
 */
function repeatsRepeat(source: string): boolean {
  const tokens = source.matchAll(/\\.|\[(?:\\.|[^\]\\])*\]|\((?:\?(?:[:=!]|<[=!]|<\w+>))?|\)|[*+?|]|\{\d+(?:,\d*)?\}|[^]/g);
  /** For each open group, 1 for short terms and 2 for long ones, plus 1 for every count around them; the last entry is the innermost one. */
  const open = [0];
  let closed = 0;
  const mark = (level: number) => { open[open.length - 1] = Math.max(open[open.length - 1], level); };
  for (const [token] of tokens) {
    const count = /^\{(\d+)(?:,(\d*))?\}$/.exec(token);
    const repeat = token === "*" || token === "+";
    const max = count?.[2] === "" ? Infinity : Number(count?.[2] ?? count?.[1]);
    if (closed && (repeat || max > 2 || (max === 2 && closed === 3))) return true;
    if (closed && max === 2) mark(closed + 1);
    closed = 0;
    if (token.startsWith("(")) open.push(0);
    else if (token === ")" && open.length > 1) {
      closed = open.pop()!;
      mark(closed);
    } else if (repeat || (count?.[2] != null && max > 9)) mark(2);
    else if (token === "?" || token === "|" || count?.[2] != null) mark(1);
  }
  return false;
}

/** The expression of a search in the code; null when the typed pattern does not compile. */
export function searchPattern(query: string, options: TextSearchOptions): RegExp | null {
  // A repeated group that itself repeats can backtrack for hours, and nothing can stop it on this thread.
  if (options.regex && repeatsRepeat(query)) return null;
  // Match the original string so case folding cannot shift the UTF-16 offsets.
  let source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  try {
    return new RegExp(source, options.caseSensitive ? "gu" : "giu");
  } catch {
    return null;
  }
}

export function findInText(text: string, query: string, options: TextSearchOptions) {
  const pattern = searchPattern(query, options);
  return pattern && spansOf(text, pattern);
}

export function spansOf(text: string, pattern: RegExp): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match[0]) spans.push({ start: match.index!, end: match.index! + match[0].length });
  }
  return spans;
}

/** Where a one-line result starts so the match is in view. */
export function snippetStart(text: string, matchStart: number, lead = 16): number {
  if (matchStart <= lead * 2 || text.length <= 48) return 0;
  const start = matchStart - lead;
  // A code point spanning the boundary starts one UTF-16 unit earlier.
  return (text.codePointAt(start - 1) ?? 0) > 0xffff ? start - 1 : start;
}
