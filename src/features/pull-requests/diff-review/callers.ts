const ignored = new Set(["if", "for", "while", "switch", "catch", "return", "function", "match", "using", "foreach"]);

export function symbols(text: string) {
  return Array.from(text.matchAll(/(?<![\p{L}\p{N}_$])[\p{L}_$][\p{L}\p{N}_$]*(?=\s*(?:<[^<>\n]+>\s*)?\()/gu))
    .filter(([name]) => !ignored.has(name));
}

const keywords = new Set([
  ...ignored, "const", "let", "var", "new", "await", "async", "public", "private", "protected", "internal", "static", "export",
  "import", "from", "class", "struct", "enum", "interface", "type", "def", "fn", "else", "throw", "yield", "this", "self", "null",
  "true", "false", "void", "in", "of", "as", "is", "not", "and", "or", "pub", "impl", "trait", "default", "case", "try", "finally",
  "readonly", "override", "virtual", "abstract", "sealed", "partial", "extends", "implements", "where", "typeof", "get", "set",
  "string", "number", "boolean", "bool", "int", "long", "double", "float", "decimal", "byte", "char", "object", "str", "mut", "undefined",
]);

/** Names on a line whose definition may be looked up: called functions first, then the rest. */
export function identifiers(text: string): string[] {
  const code = text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, " ").replace(/(?:\/\/|#(?!\w)).*$/, " ");
  const all = [...code.matchAll(/(?<![\p{L}\p{N}_$])[\p{L}_$][\p{L}\p{N}_$]*/gu)].map(([name]) => name);
  return [...new Set([...symbols(code).map(([name]) => name), ...all])].filter((name) => name.length > 1 && !keywords.has(name));
}

/** The name at a character offset of a line, also just behind its last letter. */
export function identifierAt(text: string, offset: number): string | null {
  const found = [...text.matchAll(/(?<![\p{L}\p{N}_$])[\p{L}_$][\p{L}\p{N}_$]*/gu)]
    .find((match) => match.index <= offset && offset <= match.index + match[0].length)?.[0];
  return found && found.length > 1 && !keywords.has(found) ? found : null;
}

const WORD = "[\\p{L}\\p{N}_$]";
const ATTRIBUTES = "(?:\\[[^\\]]*\\]\\s*|@[\\w.]+(?:\\([^)]*\\))?\\s+)*";
const MODIFIER = "(?:export|default|public|private|protected|internal|static|async|abstract|override|virtual|sealed|partial|readonly|required|" +
  "final|const|extern|unsafe|volatile|inline|constexpr|event|declare|accessor|get|set|pub(?:\\([^)]*\\))?)\\s+";
/** Words that stand in front of a name without being its type. */
const NOT_TYPE = "(?!(?:return|await|throw|new|if|while|for|switch|else|yield|case|using|import|from|package|type|goto|delete|typeof|extends|implements|where|in|is|as|not|and|or)\\b)";
const TYPE = `${NOT_TYPE}(?:\\([^()]*\\)|${WORD}+(?:(?:\\.|::)${WORD}+)*(?:<[^=;()]*>)?)(?:\\[[\\],\\s]*\\])*[?*&]*`;

/** Lines that declare `name`, in the common languages. */
export function definitionLines(content: string, name: string, path = "") {
  const id = name.replace(/\$/g, "\\$");
  const end = `(?!${WORD})`;
  const generics = "\\s*(?:<[^>()]*>)?\\s*";
  const patterns = [
    // A keyword says so.
    `(?:^|[\\s(])(?:function\\s*\\*?|class|interface|record|struct|enum|trait|type|def|fn|func|module|namespace|const|let|var|val|static|macro_rules!|#\\s*define|delegate\\s+\\S+)\\s+(?:\\([^)]*\\)\\s*)?${id}${end}(?!\\s*(?:[,}]|(?:from|as)\\b))`,
    // `const [a, name] =` and `const { a, name } =`
    `(?:^|\\s)(?:const|let|var)\\s*[\\[{(](?:[^=]*[^=\\p{L}\\p{N}_$])?${id}${end}(?!\\s*:)[^=]*[\\]})]\\s*=`,
    // `Type name(`, `Type name =`, `Type name;`, `Type name {`, `Type Owner::name(`
    `^\\s*${ATTRIBUTES}(?:${MODIFIER})*${TYPE}\\s+(?:${WORD}+(?:<[^>]*>)?(?:::|\\.))*${id}${end}${generics}(?:[({;,]|=(?!=))`,
    // The body of a member may start on the next line.
    `^\\s*${ATTRIBUTES}(?:${MODIFIER})+${TYPE}\\s+${id}\\s*$`,
    // Without a type: a constructor, a field, an arrow function, a method with its body, an interface property.
    `^\\s*${ATTRIBUTES}(?:${MODIFIER})+${id}${end}${generics}[?!]?\\s*(?:[(;]|:(?!:)|=(?!=))`,
    `^\\s*${id}\\s*(?::[^=]+)?=\\s*(?:async\\b|function\\b|(?:\\([^)]*\\)\\s*(?::[^=]+)?|${WORD}+\\s*)=>)`,
    `^\\s*${id}${generics}\\((?!.*(?:=>|\\bfunction\\b[^)]*\\))\\s*\\{\\s*$)[^;]*\\)[^()]*\\{\\s*$`,
    `^\\s*${id}\\??\\s*:(?!:)[^,]*;\\s*$`,
  ];
  if (/\.pyi?$/i.test(path)) patterns.push(`^${id}\\s*(?::[^=]+)?=(?!=)`);
  const declared = new RegExp(patterns.join("|"), "u");
  const member = new RegExp(`^\\s*${id}\\s*(?:[=({].*)?,?\\s*$`, "u");
  const word = new RegExp(`(?<!${WORD})${id}${end}`, "u");
  // `void name();` drops a promise in JavaScript, and declares a method elsewhere.
  const dropped = /\.[cm]?[jt]sx?$/i.test(path) ? /^\s*void\s/ : null;
  return findLines(content, (line, index, lines) => {
    if (!line.includes(name) || dropped?.test(line)) return null;
    return declared.test(line) || (member.test(line) && inEnum(lines, index)) ? line.search(word) : null;
  });
}

/** Whether the nearest block opened above a line is an enum. */
function inEnum(lines: string[], index: number) {
  for (let at = index - 1; at >= 0; at -= 1) {
    if (lines[at].includes("}")) return false;
    if (lines[at].includes("{")) return /\benum\b/.test(/^\s*\{/.test(lines[at]) ? (lines[at - 1] ?? "") : lines[at]);
  }
  return false;
}

/** Lines `match` gives an offset for, each with a few lines around it. */
function findLines(content: string, match: (line: string, index: number, lines: string[]) => number | null) {
  const lines = content.split(/\r?\n/);
  const hits = [];
  for (const [index, line] of lines.entries()) {
    if (/^\s*(?:\/\/|\*|#(?!\s*define\b))/.test(line)) continue;
    const offset = match(line, index, lines);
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

/** Files likely to declare `name` first: the open one, then those named after it. */
export function likelyFirst(paths: string[], name: string, open?: string) {
  const rank = (path: string) => {
    if (path === open) return 0;
    const file = path.slice(path.lastIndexOf("/") + 1).replace(/\..*$/, "").toLowerCase();
    return file === name.toLowerCase() ? 1 : 2;
  };
  return [...paths].sort((a, b) => rank(a) - rank(b));
}

export function unchangedPaths(files: {path: string; originalPath: string | null}[], paths: string[]) {
  const normalize = (path: string) => "/" + path.replace(/^\/+/, "");
  const changed = new Set(files.flatMap(f => [normalize(f.path), normalize(f.originalPath ?? f.path)]));
  return [...new Set(paths.map(normalize))].filter(path => !changed.has(path));
}
