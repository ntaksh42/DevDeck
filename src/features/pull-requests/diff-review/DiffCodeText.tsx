import { Fragment, memo, type ReactNode } from "react";
import { symbols } from "./callers";
import type { DiffLine } from "./diffModel";
import type { SearchHit } from "./PrDiffSearchBar";
import { renderSearchHits } from "./renderSearchHits";
import { codeBreaks, firstWordLength, withBreaks } from "./codeBreaks";
import { markRanges, type Token } from "./syntax";

const CHANGED: Record<DiffLine["kind"], string> = {
  context: "",
  add: "diff-changed bg-diff-add-word [box-decoration-break:clone]",
  del: "diff-changed bg-diff-del-word [box-decoration-break:clone]",
};

/** The leading whitespace of a line and its width in columns (tab = 4). */
export function leadOf(text: string): { length: number; columns: number } {
  const lead = /^[ \t]*/.exec(text)![0];
  return { length: lead.length, columns: [...lead].reduce((sum, char) => sum + (char === "\t" ? 4 : 1), 0) };
}

/** Four-column indents are drawn three wide, so deep code keeps its width; two-column ones stay as they are. */
export const indentScale = (unit: number) => (unit === 4 ? 0.75 : 1);

/**
 * How a wrapped line is indented. The leading spaces stay in the text (so a
 * copy keeps them) but are drawn at zero width; the indent comes from CSS
 * instead, capped at a share of the cell so a deep line in a narrow column
 * keeps its text in view. Continuation rows hang two columns further in.
 */
export function hangingIndent(text: string, scale = 1) {
  const columns = leadOf(text).columns * scale;
  const hang = `min(${columns + 2}ch, 35%)`;
  const first = `min(${columns}ch, max(0px, 35% - 2ch))`;
  return {
    first,
    paddingLeft: `calc(0.25rem + ${hang})`,
    textIndent: `calc(${first} - ${hang})`,
  };
}

/** Cuts tokens in two at a character offset. */
function splitTokens(tokens: Token[], at: number): [Token[], Token[]] {
  const head: Token[] = [];
  const tail: Token[] = [];
  let left = at;
  for (const token of tokens) {
    const cut = Math.max(0, Math.min(left, token.text.length));
    if (cut > 0) head.push({ ...token, text: token.text.slice(0, cut) });
    if (cut < token.text.length) tail.push({ ...token, text: token.text.slice(cut) });
    left -= cut;
  }
  return [head, tail];
}

/**
 * One line's code: syntax colors, then the in-line change, commented columns,
 * the columns being commented on and search hits on top. Falls back to plain
 * text when the tokens do not match the line.
 */
export const DiffCodeText = memo(function DiffCodeText({
  line,
  tokens,
  intraline = [],
  commentRanges,
  selected,
  hits,
  activeHit,
  glueLead,
  indentWidth,
  onCallers,
}: {
  line: DiffLine;
  tokens: Token[] | undefined;
  intraline?: [number, number][];
  commentRanges: [number, number][];
  selected: [number, number][];
  hits?: SearchHit[];
  activeHit?: SearchHit | null;
  /** Wrapped text: draw the indent with CSS (see hangingIndent). */
  glueLead: boolean;
  indentWidth?: string;
  onCallers: (name: string) => void;
}): ReactNode {
  const source = tokens && tokens.map((token) => token.text).join("") === line.text ? tokens : [{ text: line.text, cls: "" }];
  let shown: Token[] = markRanges(source, intraline).map((piece) => ({
    ...piece,
    cls: `${piece.cls} ${piece.changed ? CHANGED[line.kind] : ""}`.trim(),
  }));
  const decorate = (ranges: [number, number][], cls: string) => {
    if (ranges.length === 0) return;
    shown = markRanges(shown, ranges).map((piece) => ({ ...piece, cls: piece.changed ? `${piece.cls} ${cls}` : piece.cls }));
  };
  decorate(commentRanges, "rounded-xs bg-primary/10 underline decoration-primary/70 decoration-2 underline-offset-2");
  decorate(selected, "diff-selected");

  const names = symbols(line.text);
  const breaks = glueLead ? codeBreaks(line.text) : [];
  let offset = 0;
  /** Function names answer Ctrl+Click. Called once per piece, in text order. */
  function link(text: string) {
    const start = offset;
    offset += text.length;
    const parts: ReactNode[] = [];
    let pos = start;
    for (const match of names) {
      const from = Math.max(start, match.index);
      const to = Math.min(offset, match.index + match[0].length);
      if (from >= to) continue;
      parts.push(<Fragment key={`t${pos}`}>{withBreaks(line.text.slice(pos, from), pos, breaks)}</Fragment>);
      parts.push(
        <span
          key={from}
          title={`Possible callers · ${match[0]} · Ctrl+Click / Shift+F12`}
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey) onCallers(match[0]);
          }}
        >
          {line.text.slice(from, to)}
        </span>,
      );
      pos = to;
    }
    const rest = withBreaks(line.text.slice(pos, offset), pos, breaks);
    return parts.length ? [...parts, <Fragment key="rest">{rest}</Fragment>] : rest;
  }
  const draw = (pieces: Token[], base: number) =>
    hits
      ? renderSearchHits(pieces, hits, activeHit, link, base)
      : pieces.map((piece, at) => <span key={base + at} className={piece.cls} style={piece.style}>{link(piece.text)}</span>);

  const lead = leadOf(line.text).length;
  // Hits inside the indent need its real width to show.
  if (!glueLead || hits?.some((hit) => hit.start < lead)) return draw(shown, 0);
  // The leading spaces (zero width) and the first character cannot be split:
  // otherwise a long first word wraps past the spaces and leaves the first row empty.
  const [spaces, rest] = splitTokens(shown, lead);
  const paintIndent = indentWidth && intraline.some(([start]) => start < lead);
  // A hit starting inside the first word must stay in one mark, so it is not cut off.
  // Counted in the text, not in the pieces, so the rows stay put when the syntax colors arrive.
  const word = firstWordLength(line.text.slice(lead));
  const [first, tail] = splitTokens(rest, hits?.some((hit) => hit.start < lead + word) ? 0 : word);
  return (
    <>
      <span className="whitespace-pre">
        {paintIndent ? (
          <span className="absolute left-1 top-0 flex h-[1lh] indent-0" style={{ width: indentWidth }}>
            {spaces.map((piece, at) => (
              <span key={at} className={`min-w-0 ${piece.cls}`} style={{ flex: leadOf(piece.text).columns }}>
                <span className="text-[0px]">{link(piece.text)}</span>
              </span>
            ))}
          </span>
        ) : lead > 0 ? (
          <span className="text-[0px]">{spaces.map((piece, at) => <span key={at} className={piece.cls}>{link(piece.text)}</span>)}</span>
        ) : null}
        {first.map((piece, at) => <span key={at} className={piece.cls} style={piece.style}>{link(piece.text)}</span>)}
      </span>
      {draw(tail, lead + first.reduce((sum, piece) => sum + piece.text.length, 0))}
    </>
  );
});
