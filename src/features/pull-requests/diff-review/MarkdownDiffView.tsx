import { useMemo } from "react";
import { diffArrays } from "diff";
import { MarkdownView } from "@/lib/markdown";

export type MarkdownRow = { before: string | null; after: string | null };

/** Cuts Markdown at blank lines, keeping fenced code in one piece. */
export function markdownBlocks(text: string | null): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  const close = () => {
    if (current.length > 0) blocks.push(current.join("\n"));
    current = [];
  };
  for (const line of (text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      current.push(line);
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      continue;
    }
    if (!line.trim()) {
      close();
      continue;
    }
    if (mark) fence = mark;
    current.push(line);
  }
  close();
  return blocks;
}

/** Paragraphs, tables and code blocks of both versions, the same ones on one row. */
export function markdownRows(before: string | null, after: string | null): MarkdownRow[] {
  const rows: MarkdownRow[] = [];
  const parts = diffArrays(markdownBlocks(before), markdownBlocks(after));
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part.added && !part.removed) {
      for (const block of part.value) rows.push({ before: block, after: block });
      continue;
    }
    const next = parts[i + 1];
    const replaced = part.removed && next?.added;
    const old = part.removed ? part.value : [];
    const current = replaced ? next.value : part.added ? part.value : [];
    if (replaced) i += 1;
    for (let at = 0; at < Math.max(old.length, current.length); at += 1) {
      rows.push({ before: old[at] ?? null, after: current[at] ?? null });
    }
  }
  return rows;
}

const REMOVED = "border-l-2 border-destructive bg-destructive/10";
const ADDED = "border-l-2 border-success bg-success/10";

function Block({ text, tone, label }: { text: string | null; tone: string; label?: string }) {
  if (text == null) return <div className="bg-muted/40" aria-hidden="true" />;
  return (
    <div className={`min-w-0 overflow-x-auto px-4 py-0.5 ${tone}`}>
      {label ? <span className="sr-only">{label}</span> : null}
      <MarkdownView text={text} className="text-sm" />
    </div>
  );
}

/** A Markdown file as it reads, before and after, instead of its source. */
export function MarkdownDiffView({ before, after, split }: { before: string | null; after: string | null; split: boolean }) {
  const rows = useMemo(() => markdownRows(before, after), [before, after]);
  const twoSided = split && before != null && after != null;
  return (
    <div aria-label="Rendered Markdown diff" className="py-2">
      {rows.map((row, index) => {
        const same = row.before === row.after;
        if (twoSided) {
          return (
            <div key={index} className="grid grid-cols-2 divide-x divide-border">
              <Block text={row.before} tone={same ? "" : REMOVED} label={same ? undefined : "Removed:"} />
              <Block text={row.after} tone={same ? "" : ADDED} label={same ? undefined : "Added:"} />
            </div>
          );
        }
        if (same) return <Block key={index} text={row.after} tone="" />;
        return (
          <div key={index}>
            {row.before != null ? <Block text={row.before} tone={REMOVED} label="Removed:" /> : null}
            {row.after != null ? <Block text={row.after} tone={ADDED} label="Added:" /> : null}
          </div>
        );
      })}
    </div>
  );
}

export const isMarkdown = (path: string) => /\.(?:md|markdown|mdx)$/i.test(path);
