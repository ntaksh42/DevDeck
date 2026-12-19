const ignored = new Set(["if", "for", "while", "switch", "catch", "return", "function", "match", "using", "foreach"]);

export function symbols(text: string) {
  return Array.from(text.matchAll(/(?<![\p{L}\p{N}_$])[\p{L}_$][\p{L}\p{N}_$]*(?=\s*(?:<[^<>\n]+>\s*)?\()/gu))
    .filter(([name]) => !ignored.has(name));
}

const keywords = new Set([
  ...ignored, "const", "let", "var", "new", "await", "async", "public", "private", "protected", "internal", "static", "export",
  "import", "from", "class", "struct", "enum", "interface", "type", "def", "fn", "else", "throw", "yield", "this", "self", "null",
  "true", "false", "void", "in", "of", "as", "is", "not", "and", "or", "pub", "impl", "trait", "default", "case", "try", "finally",
]);

/** Names on a line whose definition may be looked up: called functions first, then the rest. */
export function identifiers(text: string): string[] {
  const code = text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, " ").replace(/(?:\/\/|#(?!\w)).*$/, " ");
  const all = [...code.matchAll(/(?<![\p{L}\p{N}_$])[\p{L}_$][\p{L}\p{N}_$]*/gu)].map(([name]) => name);
  return [...new Set([...symbols(code).map(([name]) => name), ...all])].filter((name) => name.length > 1 && !keywords.has(name));
}

/** Lines that declare `name`, in the common languages. */
export function definitionLines(content: string, name: string) {
  const id = name.replace(/\$/g, "\\$");
  const declared = new RegExp(
    `(?:^|[\\s(])(?:function\\s*\\*?|class|interface|record|struct|enum|trait|type|def|fn|func|module|namespace|const|let|var|val|static|macro_rules!|delegate\\s+\\S+)\\s+(?:\\([^)]*\\)\\s*)?${id}(?![\\w$])`, "u");
  // A method: `name(args) {` or, with a return type in front, `Type name(args)`.
  const method = new RegExp(
    `^\\s*(?:(?:export|public|private|protected|internal|static|async|abstract|override|virtual|sealed|partial|readonly|get|set)\\s+)*(?:[\\w<>\\[\\],.?]+\\s+)?${id}\\s*(?:<[^>]*>)?\\s*\\([^;]*$`, "u");
  const notMethod = /^\s*(?:return|await|throw|new|if|while|for|switch|else|yield|case|using)\b/;
  const called = new RegExp(`^\\s*${id}\\s*(?:<[^>]*>)?\\s*\\(`, "u");
  return findLines(content, (line) => {
    if (!line.includes(name)) return null;
    const isMethod = method.test(line) && !notMethod.test(line) &&
      // `name(...)` alone is a call unless a body follows.
      (!called.test(line) || /\{\s*$/.test(line)) && !/=>\s*$/.test(line);
    return declared.test(line) || isMethod ? line.search(new RegExp(`(?<![\\w$])${id}(?![\\w$])`, "u")) : null;
  });
}

/** Lines `match` gives an offset for, each with a few lines around it. */
function findLines(content: string, match: (line: string) => number | null) {
  const lines = content.split(/\r?\n/);
  const hits = [];
  for (const [index, line] of lines.entries()) {
    if (/^\s*(?:\/\/|\*|#)/.test(line)) continue;
    const offset = match(line);
    if (offset == null || offset < 0) continue;
    const start = Math.max(0, index - 4);
    hits.push({ line: index + 1, start: start + 1, snippet: lines.slice(start, index + 5), offset });
    if (hits.length === 51) break;
  }
  return hits;
}

export function callerLines(content: string, name: string) {
  return findLines(content, (line) => {
    if (!line.includes(name)) return null;
    const call = symbols(line).find((m) => m[0] === name &&
      !/\b(?:function|fn|def|func|class|new)\s*\*?\s*$/.test(line.slice(0, m.index)) &&
      !/^\s*\([^()]*\)\s*(?::[^{}]+)?\s*\{/.test(line.slice(m.index + name.length)));
    return call?.index ?? null;
  });
}

export function unchangedPaths(files: {path: string; originalPath: string | null}[], paths: string[]) {
  const normalize = (path: string) => "/" + path.replace(/^\/+/, "");
  const changed = new Set(files.flatMap(f => [normalize(f.path), normalize(f.originalPath ?? f.path)]));
  return [...new Set(paths.map(normalize))].filter(path => !changed.has(path));
}
