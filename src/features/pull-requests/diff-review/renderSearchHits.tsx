import type { ReactNode } from "react";
import type { SearchHit } from "./PrDiffSearchBar";
import type { Token } from "./syntax";

// Wrap the whole hit once, even when it crosses syntax or diff token boundaries.
export function renderSearchHits(
  tokens: Token[],
  hits: SearchHit[],
  active: SearchHit | null | undefined,
  link: (text: string) => ReactNode,
  /** Offset of the first token within the line. */
  base = 0,
) {
  const result: ReactNode[] = [];
  let tokenIndex = 0;
  let offset = base;
  let tokenStart = base;
  function takeUntil(end: number) {
    const parts: ReactNode[] = [];
    while (tokenIndex < tokens.length && offset < end) {
      const token = tokens[tokenIndex];
      const tokenEnd = tokenStart + token.text.length;
      const next = Math.min(end, tokenEnd);
      const text = token.text.slice(offset - tokenStart, next - tokenStart);
      if (text) parts.push(<span key={offset} className={token.cls} style={token.style}>{link(text)}</span>);
      offset = next;
      if (offset === tokenEnd) {
        tokenIndex++;
        tokenStart = offset;
      }
    }
    return parts;
  }
  for (const hit of hits) {
    result.push(...takeUntil(hit.start));
    result.push(
      <mark key={hit.start} aria-current={hit === active ? "true" : undefined}>
        {takeUntil(hit.end)}
      </mark>,
    );
  }
  result.push(...takeUntil(Infinity));
  return result;
}
