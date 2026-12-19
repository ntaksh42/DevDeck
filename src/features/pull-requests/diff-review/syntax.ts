/** A run of text with the highlight classes that apply to it. */
export type Token = { text: string; cls: string };

const EXTENSIONS: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  cs: "csharp", csx: "csharp", py: "python", rs: "rust", go: "go", java: "java", kt: "kotlin", kts: "kotlin",
  c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", swift: "swift", rb: "ruby", php: "php",
  json: "json", jsonc: "json", yml: "yaml", yaml: "yaml", xml: "xml", csproj: "xml", props: "xml", targets: "xml",
  config: "xml", resx: "xml", xaml: "xml", html: "xml", htm: "xml", svg: "xml", vue: "xml",
  css: "css", scss: "scss", less: "less", md: "markdown", markdown: "markdown", sql: "sql",
  sh: "bash", bash: "bash", zsh: "bash",
  ini: "ini", toml: "ini", editorconfig: "ini", gitignore: "bash",
  vb: "vbnet", lua: "lua", pl: "perl", r: "r", diff: "diff", patch: "diff", makefile: "makefile",
};

/** The highlight.js language for a path, or null when it is not one we color. */
export function languageForPath(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (name === "makefile") return "makefile";
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1) : "";
  return Object.prototype.hasOwnProperty.call(EXTENSIONS, ext) ? EXTENSIONS[ext] : null;
}

/** Highlight budget: bigger files show as plain text so the screen stays fast. */
export const MAX_HIGHLIGHT_CHARS = 200_000;

/**
 * Cuts tokens at the given character ranges and marks the pieces inside a
 * range as `changed` (the in-line diff on top of the syntax colors).
 */
export function markRanges(tokens: Token[], ranges: [number, number][]): (Token & { changed: boolean })[] {
  if (ranges.length === 0) return tokens.map((token) => ({ ...token, changed: false }));
  const out: (Token & { changed: boolean })[] = [];
  let offset = 0;
  for (const token of tokens) {
    const end = offset + token.text.length;
    const cuts = new Set<number>([offset, end]);
    for (const [from, to] of ranges) {
      if (from > offset && from < end) cuts.add(from);
      if (to > offset && to < end) cuts.add(to);
    }
    const points = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < points.length - 1; i += 1) {
      const [from, to] = [points[i], points[i + 1]];
      const changed = ranges.some(([a, b]) => from >= a && to <= b);
      out.push({ text: token.text.slice(from - offset, to - offset), cls: token.cls, changed });
    }
    offset = end;
  }
  return out;
}
