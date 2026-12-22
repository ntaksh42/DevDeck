import type { PrThread } from "@/lib/azdoCommands";
import { isThreadShown, type CommentFilter } from "./fileFilter";

const HTML_TAG = /<\/?(?:a|b|blockquote|br|code|div|em|h[1-6]|hr|i|img|li|ol|p|pre|span|strong|sub|sup|table|tbody|td|th|thead|tr|u|ul)\b[^>]*>/gi;

/** Emphasis around words; not the marks in a glob or in "__init__.py". */
const EMPHASIS = /(^|[\s([{"'])(\*\*|__)(?=\S)(.+?)(?<=\S)\2(?=$|[\s)\]}"',;:!?]|\.(?:\s|$))/gm;

/** A comment on one line of plain text: no markup, mentions by name. */
export function commentLine(content: string | null | undefined, names?: ReadonlyMap<string, string>): string {
  // Code is set aside, so nothing in it is read as markup.
  const code: string[] = [];
  const keep = (text: string) => `\u0000${code.push(text) - 1}\u0000`;
  const line = (content ?? "")
    .replace(/```suggestion[\s\S]*?(?:```|$)/g, () => ` ${keep("[suggestion]")} `)
    .replace(/```[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, text: string) => ` ${keep(text)} `)
    .replace(/`([^`\n]+)`/g, (_, text: string) => keep(text))
    .replace(/@<([^<>\s]+)>/g, (_, id: string) => `@${names?.get(id.toLowerCase()) ?? "mention"}`)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => alt || "[image]")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(HTML_TAG, " ")
    .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, "")
    .replace(EMPHASIS, "$1$3")
    // eslint-disable-next-line no-control-regex
    .replace(/\u0000(\d+)\u0000/g, (_, at: string) => code[Number(at)])
    .replace(/\s+/g, " ")
    .trim();
  return line || "(empty comment)";
}

/** The threads listed under each file, in line order; those on the whole file come first. */
export function threadsByFile(threads: PrThread[], filter: CommentFilter): ReadonlyMap<string, PrThread[]> {
  const byFile = new Map<string, PrThread[]>();
  for (const thread of threads) {
    if (!thread.filePath || !isThreadShown(thread, filter)) continue;
    byFile.set(thread.filePath, [...(byFile.get(thread.filePath) ?? []), thread]);
  }
  const line = (thread: PrThread) => thread.rightLine ?? thread.leftLine ?? 0;
  for (const list of byFile.values()) list.sort((a, b) => line(a) - line(b) || a.id - b.id);
  return byFile;
}
