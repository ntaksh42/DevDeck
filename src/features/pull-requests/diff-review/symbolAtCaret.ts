import { identifierAt, identifiers, symbols } from "./callers";
import { codeCaret } from "./diffTextSelection";
import type { SymbolSearch } from "./PrCallers";

/** The names of the cursor line to look up, starting at the one that was clicked or selected. */
export function symbolsToLookUp(kind: SymbolSearch, text: string, line: number | null, container: HTMLElement | null) {
  const names = kind === "callers" ? [...new Set(symbols(text).map(([name]) => name))] : identifiers(text);
  const caret = codeCaret(container);
  // The caret stays behind when the keyboard moves the cursor to another line.
  const clicked = caret && caret.line === line ? identifierAt(caret.text, caret.offset) : null;
  // A name in a comment or a string is not in the list, but may still be looked up.
  if (clicked && kind === "definition" && !names.includes(clicked)) names.unshift(clicked);
  const name = clicked && names.includes(clicked) ? clicked : names[0];
  return name ? { name, names } : null;
}
