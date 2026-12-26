import { compareGraphs, type Declaration, type Link } from "./csharpGraph";
import { isCpp } from "./cppSource";
import { oldText } from "./diffModel";
import type { DiffCorpus } from "./prepareDiff";

const dir = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
/** Whether `path` is below `folder`. Like on Windows, the case of folder names does not matter. */
const isIn = (path: string, folder: string) => path.toLowerCase().startsWith(folder.toLowerCase());
/** Sorts the folders around `path`: the closest first, of two spellings the one `path` uses. */
const closest = (path: string) => (a: string, b: string) => b.length - a.length || Number(path.startsWith(b)) - Number(path.startsWith(a));
const file = (path: string) => path.split(/[\\/]/).pop()!;
const dll = (value: string) => /\.dll$/i.test(value) ? value : value + ".dll";

/** Paths of Azure Repos start with a slash, those of GitHub do not; the result is written like `path`. */
function resolve(path: string, include: string) {
  const parts = dir(path).split("/").filter(Boolean);
  for (const part of include.split(/[\\/]/)) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return (path.startsWith("/") ? "/" : "") + parts.join("/");
}

function scan(files: DiffCorpus, before: boolean) {
  const types = new Map<string, Declaration>();
  const links = new Map<string, Link>();
  const projects = new Map<string, string>();
  const sources = new Map<string, { code: string; line: (offset: number) => number }>();
  const versions = new Map<string, Map<string, string>>();
  /** The project that a .vcxproj lists a source file in, and the one that builds a library. */
  const listed = new Map<string, string>(), outputs = new Map<string, string>();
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
    // Visual Studio starts a .vcxproj with a byte order mark, which the XML parser rejects.
    const code = content.join("\n").replace(/^\uFEFF/, "");
    const line = (offset: number) => offsets[code.slice(0, offset).split("\n").length - 1] ?? 0;
    sources.set(path, { code, line });
    if (!/\.(?:cs|vcx)proj$|(?:^|\/)Directory\.Packages\.props$/i.test(path)) continue;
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
    if (/\.vcxproj$/i.test(path)) {
      const value = (tag: string) => [...xml.getElementsByTagName(tag)].map(node => node.textContent!.trim()).find(text => text && !text.includes("$("));
      const name = value("TargetName") ?? file(path).replace(/\.vcxproj$/i, "");
      const type = value("ConfigurationType");
      const label = name + (type === "DynamicLibrary" ? ".dll" : type === "StaticLibrary" ? ".lib" : ".exe");
      projects.set(path.toLowerCase(), path);
      types.set(path, { path, name: path, label, kind: "project", index: line(code.indexOf("<Project")), end: lines.length });
      // A DLL is linked through the import library beside it.
      if (type === "DynamicLibrary") outputs.set(name.toLowerCase() + ".dll", path);
      if (type === "DynamicLibrary" || type === "StaticLibrary") outputs.set(name.toLowerCase() + ".lib", path);
      for (const tag of ["ClCompile", "ClInclude"]) for (const node of xml.getElementsByTagName(tag)) {
        const include = node.getAttribute("Include")?.replace(/^\$\((?:ProjectDir|MSBuildThisFileDirectory|MSBuildProjectDirectory)\)/i, "");
        if (!include || /[*$]/.test(include)) continue;
        const source = resolve(path, include).toLowerCase();
        if (!listed.has(source)) listed.set(source, path);
      }
      continue;
    }
    const assembly = xml.getElementsByTagName("AssemblyName")[0]?.textContent?.trim();
    const label = dll(assembly || file(path).replace(/\.csproj$/i, ""));
    projects.set(path.toLowerCase(), path);
    types.set(path, { path, name: path, label, kind: "project", index: line(code.indexOf("<Project")), end: lines.length });
  }
  const owners = new Map<string, string>();
  function connect(from: string, to: string, path: string, index: number, kind: string, label: string) {
    if (!types.has(to)) types.set(to, { name: to, kind, label, path, index, end: index });
    const key = from + "\n" + to;
    if (!links.has(key)) links.set(key, { from, to, path, index, relation: kind === "native DLL" ? "imports" : "references" });
  }
  /** A native library, or the project in the repository that builds it. */
  function connectLibrary(from: string, value: string, path: string, index: number, kind: string) {
    const label = file(value.trim().replace(/^"|"$/g, "")), key = label.toLowerCase();
    const built = outputs.get(key) ?? outputs.get(key + ".dll");
    if (built !== from) connect(from, built ?? "native:" + key, path, index, kind, label);
  }
  for (const [path, { code, line }] of sources) {
    const candidates = [...projects.values()].filter(project => isIn(path, dir(project))).sort((a, b) => closest(path)(dir(a), dir(b)));
    const project = projects.get(path.toLowerCase()) ?? listed.get(path.toLowerCase()) ?? (candidates[0] && (!candidates[1] ||
      dir(candidates[0]) !== dir(candidates[1])) ? candidates[0] : undefined);
    if (project) owners.set(path, project);
    if (/\.cs$/i.test(path) || isCpp(path)) {
      const source = code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, s => " ".repeat(s.length));
      const pattern = isCpp(path) ? /#\s*pragma\s+comment\s*\(\s*lib\s*,\s*"([^"]+)"/g : /\b(?:DllImport|LibraryImport)(?:Attribute)?\s*\(\s*@?"([^"]+)"/g;
      for (const hit of source.matchAll(pattern)) {
        if (!project) {
          types.set(path, { name: path, label: file(path), kind: "source", path, index: 0, end: 0 });
          owners.set(path, path);
        }
        connectLibrary(project ?? path, hit[1], path, line(hit.index!), isCpp(path) ? "native library" : "native DLL");
      }
      continue;
    }
    if (!project || !/\.(?:cs|vcx)proj$|(?:^|\/)packages\.config$/i.test(path)) continue;
    const xml = new DOMParser().parseFromString(code, "application/xml");
    const central = [...versions.keys()].filter(d => isIn(path, d)).sort(closest(path))[0];
    let offset = 0;
    for (const node of xml.getElementsByTagName("*")) {
      const tag = node.localName;
      if (!["PackageReference", "ProjectReference", "Reference", "package", "AdditionalDependencies"].includes(tag)) continue;
      if (tag === "AdditionalDependencies") {
        offset = code.indexOf("<" + tag, offset + 1);
        for (const library of node.textContent!.split(";")) {
          if (/\.lib"?\s*$/i.test(library)) connectLibrary(project, library, path, line(Math.max(0, offset)), "native library");
        }
        continue;
      }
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
