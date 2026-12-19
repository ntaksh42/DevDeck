const ignored = new Set(["if", "for", "while", "switch", "catch", "return", "function", "match", "using", "foreach"]);

export function symbols(text: string) {
  return Array.from(text.matchAll(/(?<![\p{L}\p{N}_$])[\p{L}_$][\p{L}\p{N}_$]*(?=\s*(?:<[^<>\n]+>\s*)?\()/gu))
    .filter(([name]) => !ignored.has(name));
}

export function callerLines(content: string, name: string) {
  const lines = content.split(/\r?\n/);
  const hits = [];
  for (const [index, line] of lines.entries()) {
    if (!line.includes(name) || /^\s*(?:\/\/|\*|#)/.test(line)) continue;
    const call = symbols(line).find((m) => m[0] === name &&
      !/\b(?:function|fn|def|func|class|new)\s*\*?\s*$/.test(line.slice(0, m.index)) &&
      !/^\s*\([^()]*\)\s*(?::[^{}]+)?\s*\{/.test(line.slice(m.index + name.length)));
    if (!call) continue;
    const start = Math.max(0, index - 4);
    hits.push({ line: index + 1, start: start + 1, snippet: lines.slice(start, index + 5), offset: call.index });
    if (hits.length === 51) break;
  }
  return hits;
}

export function unchangedPaths(files: {path: string; originalPath: string | null}[], paths: string[]) {
  const normalize = (path: string) => "/" + path.replace(/^\/+/, "");
  const changed = new Set(files.flatMap(f => [normalize(f.path), normalize(f.originalPath ?? f.path)]));
  return [...new Set(paths.map(normalize))].filter(path => !changed.has(path));
}
