import { identifierAt, identifiers, symbols } from "./callers";
import { codeCaret } from "./diffTextSelection";
import type { SymbolSearch } from "./PrCallers";

/** The names of the cursor line to look up, starting at the one at the caret or clicked. */
export function symbolsToLookUp(
  kind: SymbolSearch,
  text: string,
  line: number | null,
  container: HTMLElement | null,
  caretOffset?: number | null,
) {
  const names = kind === "callers" ? [...new Set(symbols(text).map(([name]) => name))] : identifiers(text);
  const caret = caretOffset == null ? codeCaret(container) : null;
  // The DOM caret stays behind when the keyboard moves the cursor to another line.
  const offset = caretOffset ?? (caret && caret.line === line ? caret.offset : null);
  const atCaret = offset != null ? identifierAt(caret ? caret.text : text, offset) : null;
  // A name in a comment or a string is not in the list, but may still be looked up.
  if (atCaret && kind === "definition" && !names.includes(atCaret)) names.unshift(atCaret);
  const name = atCaret && names.includes(atCaret) ? atCaret : names[0];
  return name ? { name, names } : null;
}
