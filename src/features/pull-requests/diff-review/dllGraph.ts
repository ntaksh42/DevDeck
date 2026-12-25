import { compareGraphs, type Declaration, type Link } from "./csharpGraph";
import { oldText } from "./diffModel";
import type { DiffCorpus } from "./prepareDiff";

const dir = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
const file = (path: string) => path.split(/[\\/]/).pop()!;
const dll = (value: string) => /\.dll$/i.test(value) ? value : value + ".dll";

function resolve(path: string, include: string) {
  const parts = dir(path).split("/").filter(Boolean);
  for (const part of include.split(/[\\/]/)) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return "/" + parts.join("/");
}

function scan(files: DiffCorpus, before: boolean) {
  const types = new Map<string, Declaration>();
  const links = new Map<string, Link>();
  const projects = new Map<string, string>();
  const sources = new Map<string, { code: string; line: (offset: number) => number }>();
  const versions = new Map<string, Map<string, string>>();
  let invalid = 0;
  for (const [path, lines] of files) {
    const offsets: number[] = [];
    const content: string[] = [];
    lines.forEach((row, index) => {
      if (row.kind === (before ? "add" : "del")) return;
      offsets.push(index);
      content.push(before ? oldText(row) : row.text);
    });
    if (!content.length) continue;
    const code = content.join("\n");
    const line = (offset: number) => offsets[code.slice(0, offset).split("\n").length - 1] ?? 0;
    sources.set(path, { code, line });
    if (!/\.csproj$|\/Directory\.Packages\.props$/i.test(path)) continue;
    const xml = new DOMParser().parseFromString(code, "application/xml");
    if (xml.querySelector("parsererror")) { invalid++; continue; }
    if (/\.props$/i.test(path)) {
      const map = new Map<string, string>();
      for (const node of xml.getElementsByTagName("PackageVersion")) {
        map.set(node.getAttribute("Include") ?? "", node.getAttribute("Version") ?? "");
      }
      versions.set(dir(path), map);
      continue;
    }
    const assembly = xml.getElementsByTagName("AssemblyName")[0]?.textContent?.trim();
    const label = dll(assembly || file(path).replace(/\.csproj$/i, ""));
    projects.set(path.toLowerCase(), path);
    types.set(path, { path, name: path, label, kind: "project", index: line(code.indexOf("<Project")), end: lines.length });
  }
  const directories = [...projects.values()].sort((a, b) => dir(b).length - dir(a).length);
  const owners = new Map<string, string>();
  function connect(from: string, to: string, path: string, index: number, kind: string, label: string) {
    if (!types.has(to)) types.set(to, { name: to, kind, label, path, index, end: index });
    const key = from + "\n" + to;
    if (!links.has(key)) links.set(key, { from, to, path, index, relation: kind === "native DLL" ? "imports" : "references" });
  }
  for (const [path, { code, line }] of sources) {
    const candidates = directories.filter(project => path.startsWith(dir(project)));
    const project = projects.get(path.toLowerCase()) ?? (candidates[0] && (!candidates[1] ||
      dir(candidates[0]) !== dir(candidates[1])) ? candidates[0] : undefined);
    if (project) owners.set(path, project);
    if (/\.cs$/i.test(path)) {
      const source = code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, s => " ".repeat(s.length));
      for (const hit of source.matchAll(/\b(?:DllImport|LibraryImport)(?:Attribute)?\s*\(\s*@?"([^"]+)"/g)) {
        const label = file(hit[1]);
        if (!project) {
          types.set(path, { name: path, label: file(path), kind: "source", path, index: 0, end: 0 });
          owners.set(path, path);
        }
        connect(project ?? path, "native:" + label.toLowerCase(), path, line(hit.index!), "native DLL", label);
      }
      continue;
    }
    if (!project || !/\.csproj$|\/packages\.config$/i.test(path)) continue;
    const xml = new DOMParser().parseFromString(code, "application/xml");
    const central = [...versions.keys()].filter(d => path.startsWith(d)).sort((a, b) => b.length - a.length)[0];
    let offset = 0;
    for (const node of xml.getElementsByTagName("*")) {
      const tag = node.localName;
      if (!["PackageReference", "ProjectReference", "Reference", "package"].includes(tag)) continue;
      const value = node.getAttribute("Include") ?? node.getAttribute("id");
      if (!value) continue;
      offset = code.indexOf("<" + tag, offset + 1);
      const index = line(Math.max(0, offset));
      if (tag === "ProjectReference") {
        const target = resolve(path, value);
        connect(project, projects.get(target.toLowerCase()) ?? target, path, index, "project reference", file(target));
      } else if (tag === "Reference") {
        const name = dll(file(node.getElementsByTagName("HintPath")[0]?.textContent?.trim() || value.split(",")[0]));
        connect(project, "assembly:" + name.toLowerCase(), path, index, "assembly", name);
      } else {
        const version = node.getAttribute("Version") || node.getAttribute("version") ||
          node.getElementsByTagName("Version")[0]?.textContent?.trim() || versions.get(central)?.get(value);
        connect(project, "nuget:" + value.toLowerCase() + "@" + (version ?? ""), path, index, version ? "NuGet " + version : "NuGet", value);
      }
    }
  }
  return { types, links, owners, invalid, ambiguous: new Set<string>() };
}

export function dllGraph(files: DiffCorpus) {
  const base = scan(files, true);
  const head = scan(files, false);
  return { ...compareGraphs(base, head), owners: new Map([...base.owners, ...head.owners]), invalid: base.invalid + head.invalid };
}
