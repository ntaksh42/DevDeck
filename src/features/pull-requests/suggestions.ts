/** `text` is null for a suggestion without any line, which deletes the commented ones. */
export type CommentPart = { kind: "text"; text: string } | { kind: "suggestion"; text: string | null };

const SUGGESTION = /^[ \t]*(`{3,}|~{3,})suggestion[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t]*$/gm;

/** Cuts a comment at its ```suggestion blocks. Turned off, the comment is one piece. */
export function splitSuggestions(content: string, enabled = true): CommentPart[] {
  if (!enabled) return [{ kind: "text", text: content }];
  const normalized = content.replace(/\r\n?/g, "\n");
  const parts: CommentPart[] = [];
  let at = 0;
  for (const match of normalized.matchAll(SUGGESTION)) {
    const before = normalized.slice(at, match.index);
    if (before.trim()) parts.push({ kind: "text", text: before });
    parts.push({ kind: "suggestion", text: match[2] === "" ? null : match[2].replace(/\n$/, "") });
    at = match.index + match[0].length;
  }
  const rest = normalized.slice(at);
  if (rest.trim() || parts.length === 0) parts.push({ kind: "text", text: rest });
  return parts;
}
