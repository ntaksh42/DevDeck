/** One block of C++ code that belongs to a type: its body, or a member defined outside it. */
export type CppScope = {
  start: number; open: number; close: number;
  /** The type that the block declares. */
  type?: { name: string; at: number; kind: string; /** Where the base types start. */ bases: number };
  /** The class of a member that is defined outside it. */
  member?: string;
};
/** A data member: the range of its type, and its name. */
export type CppField = { from: number; to: number; name: string };
export type CppSource = {
  code: string; scopes: CppScope[]; fields: CppField[];
  /** Names that a forward declaration or an included header announces as types. */
  announced: Set<string>;
  /** C++/CLI code, which can use .NET types. */
  managed: boolean;
};

export const isCpp = (path: string) => /\.(?:cpp|cc|cxx|h|hh|hpp|hxx|inl|ipp|tpp|ixx|cppm)$/i.test(path);

const blank = (text: string) => text.replace(/[^\n]/g, " ");

/** Blanks the preprocessor lines, `#if 0`, and every branch after the first, which would unbalance the braces. */
function withoutDirectives(code: string) {
  const branches: { on: boolean; taken: boolean }[] = [];
  let continued = false;
  return code.split("\n").map(line => {
    const hit = continued ? null : /^\s*#\s*(\w*)\s*(.*)/.exec(line);
    const directive = continued || !!hit;
    continued = directive && /\\\s*$/.test(line);
    if (hit) {
      const top = branches[branches.length - 1];
      if (hit[1].startsWith("if")) {
        const on = !/^0\b/.test(hit[2]);
        branches.push({ on, taken: on });
      } else if (hit[1].startsWith("el") && top) {
        top.on = !top.taken;
        top.taken = true;
      } else if (hit[1] === "endif") branches.pop();
    }
    return directive || branches.some(branch => !branch.on) ? blank(line) : line;
  }).join("\n");
}

const clean = (text: string) => withoutDirectives(text.replace(
  /\bR"([^()\\\s]{0,16})\([\s\S]*?\)\1"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"|(?<!\d)'(?:\\.|[^'\\\n])*'/g, blank));

/** Blanks what is inside parentheses, braces and template arguments, and keeps every offset. */
function flatten(text: string) {
  const until = (pattern: RegExp, to: (hit: string) => string) => {
    for (let before = ""; before !== text;) { before = text; text = text.replace(pattern, to); }
  };
  until(/\([^()]*\)/g, hit => "\u0001" + " ".repeat(hit.length - 2) + "\u0002");
  until(/\{[^{}]*\}/g, blank);
  until(/(?<!\boperator\s*)<[^<>;]*>/g, blank);
  return text.replace(/\u0001/g, "(").replace(/\u0002/g, ")");
}

/** The declaration at the end of the text before a `{`, past attributes and export macros. */
const HEAD = /\b(?:(ref|value)\s+)?(enum|interface|class|struct|union)(?:\s+(class|struct))?\b\s*(?:(?:\[\[[^\]]*\]\]|(?:__declspec|alignas|__attribute__)\s*\((?:[^()]|\([^()]*\))*\))\s*|[A-Z][A-Z\d_]*\s+)*(?:[\p{L}_][\p{L}\p{N}_]*\s*::\s*)*(?!(?:final|sealed|abstract|class|struct)\b)([\p{L}_][\p{L}\p{N}_]*)\s*(?:(?:final|sealed|abstract)\s*)*(:(?!:)[^;{}]*)?$/u;
const TYPEDEF = /\btypedef\s+(struct|union|enum|class)\b[^;{}():]*$/;
/** A member defined outside its class, such as `Gateway::Charge(`. */
const MEMBER = /([\p{L}_][\p{L}\p{N}_]*)\s*::\s*(?:~\s*)?(?:operator\b[^;]*?|[\p{L}_][\p{L}\p{N}_]*)\s*\(/u;
const LABEL = /^\s*(?:(?:public|private|protected|internal|signals|Q_SIGNALS)\b[\w\s]*:(?!:)|\[\[[^\]]*\]\]|[A-Z][A-Z\d_]*[ \t]*(?:\n|\([^()]*\)))/;

/** The data member that a statement of a class body declares, if it is one. */
function fieldOf(statement: string, start: number, end: string): CppField | null {
  let text = flatten(statement);
  for (let label = LABEL.exec(text); label; label = LABEL.exec(text)) text = blank(label[0]) + text.slice(label[0].length);
  const cut = text.search(/(?<!:):(?!:)|[=[,]/);
  const head = cut < 0 ? text : text.slice(0, cut);
  if (/[()]|\b(?:using|typedef|friend|operator|event|template|namespace)\b/.test(head)) return null;
  // A property with a body of its own computes its value.
  if (end === "{" && /\bproperty\b/.test(head)) return null;
  const hit = /^([\s\S]*[\s*&^%])([\p{L}_][\p{L}\p{N}_]*)\s*$/u.exec(head);
  if (!hit || !/[\p{L}_]/u.test(hit[1]) || /^\s*(?:(?:ref|value|enum|interface)\s+)?(?:class|struct|enum|union)\s*$/.test(hit[1])) return null;
  return { from: start, to: start + hit[1].length, name: hit[2] };
}

/** Finds the types, their data members and the members defined outside them, by following the braces. */
export function readCpp(text: string): CppSource {
  const code = clean(text);
  const scopes: CppScope[] = [], fields: CppField[] = [];
  type Block = { start: number; parens: number; scope?: CppScope; space: boolean; alias?: string };
  const stack: Block[] = [];
  let start = 0, parens = 0;
  const inBody = () => { const type = stack[stack.length - 1]?.scope?.type; return !!type && type.kind !== "enum" && !parens; };
  for (const token of code.matchAll(/[{}();]/g)) {
    const at = token.index!;
    switch (token[0]) {
      case "(": parens++; break;
      case ")": parens = Math.max(0, parens - 1); break;
      case ";": {
        if (parens) break;
        const field = inBody() && fieldOf(code.slice(start, at), start, ";");
        if (field) fields.push(field);
        start = at + 1;
        break;
      }
      case "{": {
        const header = code.slice(start, at);
        const block: Block = { start, parens, space: false };
        const outside = stack.every(outer => outer.space);
        const head = parens ? null : HEAD.exec(header), alias = parens ? null : TYPEDEF.exec(header);
        if (head || alias) {
          const word = head?.[2] ?? alias![1];
          const kind = word === "enum" ? "enum" : word === "interface" ? "interface" : (head?.[1] ? head[1] + " " : "") + word;
          const name = head?.[4] ?? "";
          const bases = head?.[5] ? at - head[5].length : at;
          block.alias = alias ? kind : undefined;
          block.scope = { start, open: at, close: code.length, type: { name, kind, bases, at: head ? start + head.index + head[0].lastIndexOf(name, head[0].length - (head[5]?.length ?? 0)) : at } };
          scopes.push(block.scope);
        } else if (inBody()) {
          const field = fieldOf(header, start, "{");
          if (field) fields.push(field);
        } else if (outside && !parens) {
          block.space = /\bnamespace\b[^()=]*$/.test(header) || /^\s*extern\s*$/.test(header);
          const member = block.space ? null : MEMBER.exec(flatten(header));
          if (member) scopes.push(block.scope = { start, open: at, close: code.length, member: member[1] });
        }
        stack.push(block);
        start = at + 1;
        parens = 0;
        break;
      }
      default: {
        const block = stack.pop();
        parens = block?.parens ?? 0;
        start = at + 1;
        if (!block) break;
        if (block.scope) block.scope.close = at;
        if (block.alias) block.scope!.type!.name = /^\s*([\p{L}_][\p{L}\p{N}_]*)/u.exec(code.slice(at + 1, at + 200))?.[1] ?? block.scope!.type!.name;
        // `: a{1}, b{2} {` and a value in an argument go on with the same statement.
        if (parens) start = block.start;
        else if (!block.scope?.type && !block.space && /^\s*[,{]/.test(code.slice(at + 1, at + 200))) {
          start = block.start;
          if (block.scope) scopes.splice(scopes.indexOf(block.scope), 1);
        }
      }
    }
  }
  const announced = new Set<string>();
  for (const hit of code.matchAll(/\b(?:class|struct)\s+(?:[A-Z][A-Z\d_]*\s+)?([\p{L}_][\p{L}\p{N}_]*)\s*;/gu)) announced.add(hit[1]);
  for (const hit of text.matchAll(/^\s*#\s*include\s*"(?:[^"\n]*[\\/])?([^"\\/\n]+)\.\w+"/gm)) announced.add(hit[1]);
  return {
    code, fields, announced, scopes: scopes.filter(scope => scope.member || scope.type?.name).sort((a, b) => a.start - b.start || b.close - a.close),
    managed: /\bgcnew\b|\b(?:ref|value)\s+(?:class|struct)\b|\binterface\s+(?:class|struct)\b|\busing\s+namespace\s+System\b|\w\^(?:\s+\w+\s*[,;)=(]|\s*[>)])/.test(code),
  };
}
