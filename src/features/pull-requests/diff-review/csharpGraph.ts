import { isDotnetType } from "./dotnetTypes";
import { oldText } from "./diffModel";
import type { DiffCorpus } from "./prepareDiff";

export type Place = { path: string; index: number };
export type Declaration = Place & { name: string; kind: string; end: number; label?: string; /** The other places that declare a `partial` type. */ parts?: Declaration[] };
export type Link = Place & { from: string; to: string; relation: "has" | "uses" | "calls" | "inherits" | "implements" | "imports" | "references"; /** The field or property that holds the type. */ member?: string };
export type Edge = Link & { status: "added" | "removed" | "same" };

/** The rest of a field or property after a type in it, such as `> _lines = [];`. A computed property holds nothing. */
const FIELD = /^[\s\w<>,.?[\]]*?[\s>\]?]([\p{L}_][\p{L}\p{N}_]*)\s*(?:;|=(?!>)|\{\s*(?:(?:public|private|protected|internal)\s+)*(?:get|set|init)\s*;)/u;
/** The same for a parameter of a record, which is a property too. */
const RECORD_FIELD = /^(?:\s*,(?:[^<>()]|<[^<>()]*>)*>)?[\s\w<>.?[\]]*?[\s>\]?]([\p{L}_][\p{L}\p{N}_]*)\s*[,)=]/u;

/** Whether a word starts or belongs to the type of a member, not to its value, an attribute, a constraint or an event. */
function inMemberType(code: string, index: number, after: string, parameter: boolean) {
  if (/^\s*\./.test(after)) return false;
  const near = code.slice(Math.max(0, index - 400), index);
  const lead = near.slice(Math.max(near.lastIndexOf(";"), near.lastIndexOf("{"), near.lastIndexOf("}")) + 1);
  return lead.lastIndexOf("[") <= lead.lastIndexOf("]") && !/=|\b(?:where|event)\b/.test(parameter ? lead.slice(lead.lastIndexOf(",") + 1) : lead);
}

/** Every place that declares a type. */
export const declarations = (type: Declaration) => [type, ...type.parts ?? []];

const rank = (edge: Edge) => ["inherits", "implements"].includes(edge.relation) ? 0 : edge.relation === "has" ? 1 : 2;

/** One link for each pair of types: the closest one that is still there. A class that holds another also uses it. */
export function strongest(edges: Edge[]): Edge[] {
  const pairs = new Map<string, Edge>();
  for (const edge of edges) {
    const key = edge.from + "\n" + edge.to, known = pairs.get(key);
    const order = (e: Edge) => (e.status === "removed" ? 3 : 0) + rank(e);
    if (!known || order(edge) < order(known)) pairs.set(key, edge);
  }
  return [...pairs.values()];
}

// Match unique type names and distinguish use sites without a declaration.
function snapshot(files: DiffCorpus, before: boolean) {
  const types = new Map<string, Declaration>();
  const ambiguous = new Set<string>();
  /** Namespaces of partial types, the ones that may be declared more than once. */
  const spaces = new Map<string, string | null>();
  const unresolved = new Map<string, Declaration>();
  const links = new Map<string, Link>();
  const sources = new Map<string, { code: string; offsets: number[] }>();
  for (const [path, lines] of files) {
    if (!/\.cs$/i.test(path)) continue;
    const offsets: number[] = [];
    const content: string[] = [];
    lines.forEach((line, index) => {
      if (line.kind === (before ? "add" : "del")) return;
      offsets.push(index);
      content.push(before ? oldText(line) : line.text);
    });
    const code = content.join("\n")
      .replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?"""|@"(?:""|[^"])*"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
        match => match.replace(/[^\n]/g, " "));
    sources.set(path, { code, offsets });
    let row = 0;
    for (const hit of code.matchAll(/\n|\b(partial\s+)?(class|interface|struct|enum|record(?:\s+(?:class|struct))?)\s+(?!where\b)([\p{L}_][\p{L}\p{N}_]*)/gu)) {
      if (!hit[2]) { row++; continue; }
      row += hit[0].split("\n").length - 1;
      const name = hit[3], kind = hit[2], known = types.get(name);
      const type: Declaration = { name, kind, path, index: offsets[row], end: offsets[row] };
      const space = hit[1] ? [...code.slice(0, hit.index).matchAll(/\bnamespace\s+([\w.]+)/g)].pop()?.[1] ?? "" : null;
      if (!known) { types.set(name, type); spaces.set(name, space); }
      else if (space !== null && spaces.get(name) === space && known.kind === kind) (known.parts ??= []).push(type);
      else ambiguous.add(name);
    }
  }
  for (const name of ambiguous) types.delete(name);
  for (const [path, { code, offsets }] of sources) {
    let row = 0, depth = 0;
    const stack: { owner: Declaration; depth: number; bases: boolean; nesting: number; parens: number; variables: Map<string, string> }[] = [];
    let declaration = false;
    for (const token of code.matchAll(/\n|[\p{L}_][\p{L}\p{N}_]*|[{}:;()<>\[\]]/gu)) {
      const word = token[0];
      if (word === "\n") { row++; continue; }
      if (/^(class|interface|struct|enum|record)$/.test(word)) {
        declaration = true;
        continue;
      }
      const type = declaration ? types.get(word) : undefined;
      const declared = type && declarations(type).find(part => part.index === offsets[row] && part.path === path);
      declaration = false;
      if (declared) {
        stack.push({ owner: declared, depth, bases: false, nesting: 0, parens: 0, variables: new Map() });
        continue;
      }
      const current = stack[stack.length - 1];
      if (word === "{") depth++;
      if (word === "}") depth--;
      if (!current?.owner) continue;
      if (word === "(") current.parens++;
      if (word === ")") current.parens--;
      const { owner } = current;
      owner.end = offsets[row];
      if (depth === current.depth && (word === "}" || word === ";")) { stack.pop(); continue; }
      if (depth === current.depth) {
        if (word === ":" && !current.nesting) current.bases = true;
        if (word === "where") current.bases = false;
        if ("(<[".includes(word)) current.nesting++;
        if (")>]".includes(word)) current.nesting = Math.max(0, current.nesting - 1);
      }
      if (!/^[\p{L}_]/u.test(word)) continue;
      const after = code.slice(token.index! + word.length, token.index! + word.length + 180);
      if (word === "var") {
        const inferred = /^\s+(\w+)\s*=\s*new\s+(\w+)/.exec(after);
        if (inferred) current.variables.set(inferred[1], inferred[2]);
      }
      const called = /^\s*\??\.\s*[\p{L}_][\p{L}\p{N}_]*\s*(?:<[^;{}()]+>)?\s*\(/u.test(after);
      if (called && /\.\s*$/.test(code.slice(Math.max(0, token.index! - 12), token.index))
        && !current.variables.has(word)) continue;
      const identifier = called ? current.variables.get(word) ?? word : word;
      if (identifier === owner.name || ambiguous.has(identifier)) continue;
      const variable = /^(?:<[^;{}()]+>)?\??\s+([\p{L}_][\p{L}\p{N}_]*)\s*[,;=){]/u.exec(after);
      const field = called || !inMemberType(code, token.index!, after, current.parens > 0) ? null
        : depth === current.depth + 1 && !current.parens ? FIELD.exec(after)
        : depth === current.depth && !current.bases && current.parens === 1 && owner.kind.startsWith("record") ? RECORD_FIELD.exec(after) : null;
      let target = types.get(identifier);
      if (!target) {
        if (!/^[A-Z][\w]+$/.test(identifier) || isDotnetType(identifier)) continue;
        const prefix = code.slice(Math.max(0, token.index! - 80), token.index);
        const constructed = /\bnew\s+$/.test(prefix) && /^(?:<[^;{}()]+>)?\s*[(\[{]/.test(after);
        const argument = /<[^;(){}>]*$/.test(prefix) && /^\s*[,>]/.test(after);
        if (!variable && !field && !called && !constructed && !argument) continue;
        const name = "unresolved:" + identifier;
        target = { name, label: identifier, kind: "unresolved", path, index: offsets[row], end: offsets[row] };
        if (!unresolved.has(name)) unresolved.set(name, target);
      }
      if (variable) current.variables.set(variable[1], identifier);
      const relation = depth === current.depth && current.bases && !current.nesting
        ? target.kind === "interface" && owner.kind !== "interface" ? "implements" : "inherits"
        : field ? "has" : called ? "calls" : "uses";
      const key = [owner.name, relation === "calls" ? "uses" : relation, target.name].join(" ");
      if (!links.has(key) || (called && links.get(key)?.relation === "uses")) {
        links.set(key, { from: owner.name, to: target.name, relation, path, index: offsets[row], ...(field ? { member: field[1] } : {}) });
      }
    }
  }
  for (const [key, type] of unresolved) types.set(key, type);
  return { types, links, ambiguous };
}

export function csharpGraph(files: DiffCorpus) {
  const base = snapshot(files, true);
  const head = snapshot(files, false);
  return compareGraphs(base, head);
}

export function compareGraphs(base: ReturnType<typeof snapshot>, head: ReturnType<typeof snapshot>) {
  const ambiguous = new Set([...base.ambiguous, ...head.ambiguous]);
  const types = new Map([...base.types, ...head.types]);
  // A part that the pull request deletes still belongs to the type.
  for (const [name, old] of base.types) {
    const type = types.get(name)!;
    const gone = declarations(old).filter(part => !declarations(type).some(now => now.path === part.path));
    if (gone.length && (old.parts || type.parts)) types.set(name, { ...type, parts: [...type.parts ?? [], ...gone.map(({ parts: _, ...part }) => part)] });
  }
  for (const name of ambiguous) types.delete(name);
  const edges: Edge[] = [];
  for (const [key, link] of new Map([...base.links, ...head.links])) {
    if (!types.has(link.from) || !types.has(link.to)) continue;
    edges.push({ ...link, status: !head.links.has(key) ? "removed" : base.links.has(key) ? "same" : "added" });
  }
  edges.sort((a, b) => a.status.localeCompare(b.status) || a.to.localeCompare(b.to));
  return { types, edges, omitted: ambiguous.size };
}
