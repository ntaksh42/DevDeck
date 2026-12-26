import type { Declaration, Link } from "./csharpGraph";
import type { CppSource } from "./cppSource";

const NAME = /[\p{L}_][\p{L}\p{N}_]*/gu;
const MODIFIERS = String.raw`(?:\s*(?:\bconst\b|[*&^%]))*\s*`;
/** What follows a type that declares a variable, or that a smart pointer holds. */
const VARIABLE = new RegExp(String.raw`^(?:\s*<[^;{}()]+>)?${MODIFIERS}([\p{L}_][\p{L}\p{N}_]*)\s*(?:[,;=(){[:]|$)`, "u");
const HELD = new RegExp(String.raw`^${MODIFIERS}>${MODIFIERS}([\p{L}_][\p{L}\p{N}_]*)\s*(?:[,;=(){[:]|$)`, "u");
const POINTER = /(?:_ptr|ComPtr|QPointer|QSharedPointer|gcroot)\s*<\s*(?:const\s+)?(?:\w+\s*::\s*)*$/;
const CREATED = /\bauto\s*[*&^]?\s*([\p{L}_][\p{L}\p{N}_]*)\s*=\s*(?:new\s+|gcnew\s+|(?:std\s*::\s*)?make_(?:unique|shared)\s*<\s*)?(?:\w+\s*::\s*)*$/u;

type Target = { name: string; kind: string };
type Context = {
  /** The type behind a name, or undefined when none is known. */
  find: (name: string) => Declaration | undefined;
  skip: (name: string) => boolean;
  unknown: (name: string, offset: number) => Declaration;
  link: (from: Declaration, to: Target, relation: Link["relation"], offset: number, member?: string) => void;
};

/** The type that owns the code at each scope of a file. */
export type OwnedSource = CppSource & { owners: Map<CppSource["scopes"][number], Declaration> };

function variableAt(code: string, at: number, word: string) {
  const before = code.slice(Math.max(0, at - 120), at), after = code.slice(at + word.length, at + word.length + 180);
  if (POINTER.test(before)) return HELD.exec(after)?.[1];
  return VARIABLE.exec(after)?.[1] ?? (/^\s*::/.test(after) ? undefined : CREATED.exec(before)?.[1]);
}

/** The types of the data members, which the members defined in another file use as well. */
export function cppMembers(source: OwnedSource, find: Context["find"], members: Map<string, Map<string, string>>) {
  for (const field of source.fields) {
    const scope = [...source.scopes].reverse().find(s => s.type && s.open < field.from && field.to <= s.close);
    const owner = scope && source.owners.get(scope);
    if (!owner) continue;
    for (const token of source.code.slice(field.from, field.to).matchAll(NAME)) {
      const known = find(token[0]) || source.announced.has(token[0]);
      if (!known || variableAt(source.code, field.from + token.index!, token[0]) !== field.name) continue;
      if (!members.has(owner.name)) members.set(owner.name, new Map());
      members.get(owner.name)!.set(field.name, token[0]);
    }
  }
}

/** Links the types that the code of a type mentions. */
export function linkCpp(source: OwnedSource, members: Map<string, Map<string, string>>, { find, skip, unknown, link }: Context) {
  const { code, scopes, fields, owners, announced } = source;
  const stack: { scope: CppSource["scopes"][number]; variables: Map<string, string> }[] = [];
  let next = 0, nextField = 0;
  for (const token of code.matchAll(NAME)) {
    const word = token[0], at = token.index!;
    while (stack.length && stack[stack.length - 1].scope.close < at) stack.pop();
    while (next < scopes.length && scopes[next].start <= at) {
      if (scopes[next].close >= at) stack.push({ scope: scopes[next], variables: new Map() });
      next++;
    }
    while (nextField < fields.length && fields[nextField].to <= at) nextField++;
    const current = stack[stack.length - 1];
    const owner = current && owners.get(current.scope);
    if (!owner || (current.scope.type?.kind === "enum" && at > current.scope.open)) continue;
    const { scope, variables } = current;
    const typeOf = (name: string) => variables.get(name) ?? members.get(owner.name)?.get(name);
    // Most words are neither a type nor a variable of one.
    if (!find(word) && !announced.has(word) && !typeOf(word)) continue;
    const before = code.slice(Math.max(0, at - 120), at), after = code.slice(at + word.length, at + word.length + 180);
    const onVariable = /^\s*(?:->|\.)\s*[\p{L}_][\p{L}\p{N}_]*\s*(?:<[^;{}()]+>)?\s*\(/u.test(after) ? typeOf(word) : undefined;
    if (!onVariable && /(?:\.|->)\s*$/.test(before)) continue;
    const identifier = onVariable ?? word;
    if (identifier === owner.name || skip(identifier)) continue;
    let target = find(identifier);
    if (!target && !announced.has(identifier)) continue;
    // `class Gateway;` only announces a name.
    if (/^\s*;/.test(after) && /(?<!\bfriend\s+)\b(?:class|struct|union|enum)\s+$/.test(before)) continue;
    const qualifier = /^\s*(?:<[^;{}()]*>\s*)?::/.test(after);
    // `struct Outer::Name {` says where the type lives.
    if (qualifier && scope.type && at < scope.type.at) continue;
    const called = !!onVariable || /^\s*(?:<[^;{}()]*>\s*)?::\s*[\p{L}_][\p{L}\p{N}_]*\s*(?:<[^;{}()]+>)?\s*\(/u.test(after);
    const variable = onVariable ? undefined : variableAt(code, at, word);
    const field = fields[nextField]?.from <= at && !qualifier ? fields[nextField] : undefined;
    const lead = scope.type && at > scope.type.bases && at < scope.open ? code.slice(scope.type.bases, at) : null;
    const base = lead !== null && !qualifier && lead.split("<").length === lead.split(">").length;
    if (!target) {
      const created = /\b(?:new|gcnew)\s+(?:\w+\s*::\s*)*$/.test(before);
      const argument = /<[^;(){}>]*$/.test(before) && /^\s*[*&^]*\s*[,>]/.test(after);
      if (!variable && !field && !called && !created && !argument && !base) continue;
      target = unknown(identifier, at);
    }
    if (variable) variables.set(variable, identifier);
    const relation = base ? target.kind === "interface" && owner.kind !== "interface" ? "implements" : "inherits"
      : field ? "has" : called ? "calls" : "uses";
    link(owner, target, relation, at, field?.name);
  }
}
