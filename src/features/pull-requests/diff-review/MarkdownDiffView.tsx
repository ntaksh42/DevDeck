import { useMemo, useState, type ReactNode, type MouseEvent } from "react";
import { MessageSquarePlus } from "lucide-react";
import { matchLines } from "./matchLines";
import type { DiffSide } from "./threadPlacement";
import { MarkdownView } from "@/lib/markdown";

export type MarkdownRange = { side: DiffSide; first: number; last: number };
type BlockSource = Omit<MarkdownRange, "side"> & { text: string };
type MarkdownRow = { before: BlockSource | null; after: BlockSource | null };

/** Cuts Markdown at blank lines, keeping fenced code in one piece. */
function markdownBlocks(text: string | null): BlockSource[] {
  const blocks: BlockSource[] = [];
  let first = 1;
  let current: string[] = [];
  let fence: string | null = null;
  const close = () => {
    if (current.length > 0) blocks.push({ text: current.join("\n"), first, last: first + current.length - 1 });
    current = [];
  };
  for (const [index, line] of (text ?? "").replace(/\r\n?/g, "\n").split("\n").entries()) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      current.push(line);
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
      continue;
    }
    if (!line.trim()) {
      close();
      continue;
    }
    if (current.length === 0) first = index + 1;
    if (mark && (mark[0] === "~" || !line.trimStart().slice(mark.length).includes("`"))) fence = mark;
    current.push(line);
  }
  close();
  return blocks;
}

/** Paragraphs, tables and code blocks of both versions, the same ones on one row. */
export function markdownRows(before: string | null, after: string | null): MarkdownRow[] {
  const rows: MarkdownRow[] = [];
  const oldBlocks = markdownBlocks(before);
  const newBlocks = markdownBlocks(after);
  const matches = matchLines(oldBlocks.map((block) => block.text), newBlocks.map((block) => block.text));
  let oldAt = 0;
  let newAt = 0;
  // Between two matches, what was removed stands beside what was added.
  for (const [oldEnd, newEnd] of [...matches, [oldBlocks.length, newBlocks.length]]) {
    while (oldAt < oldEnd || newAt < newEnd) {
      rows.push({ before: oldAt < oldEnd ? oldBlocks[oldAt++] : null, after: newAt < newEnd ? newBlocks[newAt++] : null });
    }
    if (oldAt < oldBlocks.length && newAt < newBlocks.length) rows.push({ before: oldBlocks[oldAt++], after: newBlocks[newAt++] });
  }
  return rows;
}

const REMOVED = "border-l-2 border-destructive bg-destructive/10";
const ADDED = "border-l-2 border-success bg-success/10";

export type MarkdownAnnotation = MarkdownRange & { id: string; content: ReactNode };
/** Where the images of the text come from. */
export type MarkdownImages = {
  baseUrl: string | null;
  attachment: (url: string) => Promise<string | null>;
  file: Record<DiffSide, (src: string) => Promise<string | null> | null>;
};
export type MarkdownReview = {
  annotations: MarkdownAnnotation[];
  onComment: (range: MarkdownRange, trigger: HTMLButtonElement) => void;
};

function selectionBlock(node: Node | null) {
  return (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-markdown-side]");
}

function readSelection(root: HTMLElement): MarkdownRange | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.toString().trim()) return null;
  const range = selection.getRangeAt(0);
  const start = selectionBlock(range.startContainer);
  const end = selectionBlock(range.endContainer);
  if (!start || !end || !root.contains(start) || !root.contains(end)) return null;
  const side = start.dataset.markdownSide as DiffSide;
  if (side !== end.dataset.markdownSide) return null;
  return { side, first: Number(start.dataset.first), last: Number(end.dataset.last) };
}

/** The line under the cursor: its number on that side and its index in the diff. */
export type MarkdownCursor = { side: DiffSide; line: number; index: number };

export function MarkdownDiffView({ before, after, split, review, images, cursor }: {
  before: string | null;
  after: string | null;
  split: boolean;
  review: MarkdownReview;
  images?: MarkdownImages;
  cursor?: MarkdownCursor | null;
}) {
  const rows = useMemo(() => markdownRows(before, after), [before, after]);
  const twoSided = split && before != null && after != null;
  const [selection, setSelection] = useState<MarkdownRange | null>(null);
  const annotations = new Map<string, MarkdownAnnotation[]>();
  const unplaced: MarkdownAnnotation[] = [];
  for (const annotation of review.annotations) {
    const index = rows.findIndex((row) => {
      const block = annotation.side === "left" ? row.before : row.after;
      return block && annotation.last >= block.first && annotation.last <= block.last;
    });
    if (index < 0) unplaced.push(annotation);
    else {
      const row = rows[index];
      const side = !twoSided && row.before?.text === row.after?.text ? "right" : annotation.side;
      const key = `${index}:${side}`;
      const previous = annotations.get(key);
      if (previous) previous.push(annotation);
      else annotations.set(key, [annotation]);
    }
  }

  // A line between blocks belongs to the next one, a blank line at the end to the last.
  const sideRows = cursor ? rows.filter((row) => (cursor.side === "left" ? row.before : row.after)) : [];
  const cursorRow = sideRows.find((row) => (cursor!.side === "left" ? row.before : row.after)!.last >= cursor!.line) ?? sideRows[sideRows.length - 1];
  // In one column an unchanged block is drawn once, as the new one.
  const cursorBlock = !cursorRow ? null
    : cursor!.side === "right" || (!twoSided && cursorRow.before?.text === cursorRow.after?.text) ? cursorRow.after : cursorRow.before;

  function discussion(items: MarkdownAnnotation[]) {
    return items.length > 0 ? (
      <div className="mx-3 my-1.5 max-w-3xl space-y-2 border-l-2 border-primary/30 pl-2">
        {items.map(({ id, side, first, last, content }) => (
          <section key={id} className="min-w-0 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {side === "left" ? "Before" : "After"} · {first === last ? `L${last}` : `L${first}–${last}`}
            </p>
            {content}
          </section>
        ))}
      </div>
    ) : null;
  }

  function block(source: BlockSource | null, side: DiffSide, index: number, tone = "", label?: string) {
    if (!source) return <div className="bg-muted/40" aria-hidden="true" />;
    const selected = selection?.side === side && selection.last === source.last ? selection : null;
    const open = (event: MouseEvent<HTMLButtonElement>) => {
      const range = selected ?? { side, first: source.first, last: source.last };
      window.getSelection()?.removeAllRanges();
      setSelection(null);
      review.onComment(range, event.currentTarget);
    };
    const current = source === cursorBlock;
    return (
      <div className="min-w-0">
        <div data-diff-line={current ? cursor?.index : undefined} aria-current={current || undefined} className={`group relative py-0.5 pl-4 pr-10 ${tone} ${current ? "outline outline-2 -outline-offset-2 outline-ring" : ""}`}>
          {label ? <span className="sr-only">{label}</span> : null}
          <div data-markdown-side={side} data-first={source.first} data-last={source.last} className="overflow-x-auto">
            <MarkdownView text={source.text} className="text-sm" baseUrl={images?.baseUrl} resolveImageSource={images?.attachment} resolveFileImage={images?.file[side]} />
          </div>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={open}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
            aria-label={selected ? "Comment on selected Markdown" : `Comment on ${side === "left" ? "before" : "after"} Markdown, lines ${source.first} to ${source.last}`}
            className={`inline-flex h-7 items-center gap-1 rounded border border-input bg-field px-1.5 text-xs text-link shadow-sm hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected ? "mt-1 mb-0.5" : "absolute right-2 top-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
          >
            <MessageSquarePlus className="size-4" aria-hidden="true" />
            {selected ? "Comment" : null}
          </button>
        </div>
        {discussion(annotations.get(`${index}:${side}`) ?? [])}
      </div>
    );
  }

  return (
    <div
      aria-label="Rendered Markdown diff"
      className="py-2"
      onPointerDown={(event) => { if (selectionBlock(event.target as Node)) setSelection(null); }}
      onMouseUp={(event) => {
        if (!(event.target as Element).closest("button")) setSelection(readSelection(event.currentTarget));
      }}
      onKeyUp={(event) => { if (event.shiftKey) setSelection(readSelection(event.currentTarget)); }}
    >
      {rows.map((row, index) => {
        const same = row.before?.text === row.after?.text;
        return (
          <div key={index} className={twoSided ? "grid grid-cols-2 divide-x divide-border" : undefined}>
            {twoSided || (!same && row.before) ? block(row.before, "left", index, same ? "" : REMOVED, same ? undefined : "Removed") : null}
            {twoSided || row.after ? block(row.after, "right", index, same ? "" : ADDED, same ? undefined : "Added") : null}
          </div>
        );
      })}
      {unplaced.length > 0 ? <div className="border-t border-border pt-2">{discussion(unplaced)}</div> : null}
    </div>
  );
}

export const isMarkdown = (path: string) => /\.(?:md|markdown|mdx)$/i.test(path);
