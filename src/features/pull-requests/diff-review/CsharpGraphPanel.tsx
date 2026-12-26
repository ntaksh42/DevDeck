import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Maximize2, Minimize2, Network, X } from "lucide-react";
import { csharpGraph, declarations, type Declaration, type Place } from "./csharpGraph";
import { isCpp } from "./cppSource";
import type { DiffCorpusState } from "./useDiffCorpus";
import { DependencyDiagram } from "./DependencyDiagram";
import { NearbyDiagram } from "./NearbyDiagram";
import type { ReviewPullRequestSummary, PullRequestChanges } from "@/lib/azdoCommands";
import { dllGraph } from "./dllGraph";
import { layerOrder } from "./layerLayout";
import { useDependencySources } from "./useDependencySources";
import { ResizeHandle } from "@/components/ResizeHandle";
import { useWindowWidth } from "./reviewPrefs";

const WIDTH_KEY = "prDiffGraphWidth";
const DEFAULT_WIDTH = 520;
const MIN_WIDTH = 368;
/** Space the file list and the diff keep beside the panel. */
const MIN_REST = 680;

const control = "rounded p-1 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

export function CsharpGraphPanel({ pr, changes, corpus, origin, onClose, onOpen, onFollow }: {
  pr: ReviewPullRequestSummary;
  changes?: PullRequestChanges;
  corpus: DiffCorpusState;
  origin?: Place;
  onClose: () => void;
  onOpen: (path: string, index: number) => void;
  /** Shows a place in the diff and leaves the keyboard in the panel. */
  onFollow: (path: string, index: number) => void;
}) {
  const sources = useDependencySources(pr, changes, corpus);
  const [dll, setDll] = useState(false);
  const [snippet, setSnippet] = useState<Place>();
  const [whole, setWhole] = useState(false);
  /** Moves the keyboard to the new center when it was chosen in the diagram. */
  const [grabFocus, setGrabFocus] = useState(false);
  /** Where the panel sat before it was widened over the file list and the diff. */
  const [wide, setWide] = useState<{ top: number; height: number }>();
  const projects = useMemo(() => dllGraph(sources.lines), [sources.lines]);
  const assemblies = dll ? projects : null;
  const groupOf = useCallback((type: Declaration) => {
    if (dll) return type.kind.startsWith("NuGet") ? "NuGet" : type.kind === "native DLL" ? "Native DLLs" : type.kind === "native library" ? "Native libraries" : type.kind === "assembly" ? "Assemblies" : "Projects";
    if (type.kind === "unresolved") return "Not found in the repository";
    const project = projects.owners.get(type.path);
    return (project && projects.types.get(project)?.label?.replace(/\.(?:dll|lib|exe)$/i, "")) || type.path.replace(/^\//, "").split("/").slice(0, -1).join("/") || "/";
  }, [dll, projects]);
  const graph = useMemo(() => assemblies ?? csharpGraph(sources.lines), [assemblies, sources.lines]);
  /** The projects as layers: those that reference others first. */
  const projectOrder = useMemo(() => {
    const name = (id: string) => projects.types.get(id)!.label!.replace(/\.(?:dll|lib|exe)$/i, "");
    const own = [...projects.types.values()].filter(type => type.kind === "project").map(type => type.name);
    return layerOrder([...new Set(own.map(name))], projects.edges.filter(e => own.includes(e.from) && own.includes(e.to)).map(e => ({ from: name(e.from), to: name(e.to) })));
  }, [projects]);
  const [trail, setTrail] = useState<string[]>([]);
  const [lastPath, setLastPath] = useState(origin?.path);
  if (lastPath !== origin?.path) {
    setLastPath(origin?.path);
    // The diff that followed a new center keeps it; any other file starts over.
    const center = graph.types.get(trail[trail.length - 1]);
    if (!center || !declarations(center).some(part => part.path === origin?.path)) {
      setTrail([]);
      setSnippet(undefined);
      setGrabFocus(false);
    }
  }
  const max = Math.max(MIN_WIDTH, useWindowWidth() - MIN_REST);
  const [stored, setStored] = useState(() => Number(window.localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH);
  const width = Math.min(max, Math.max(MIN_WIDTH, stored));
  const resize = (next: number) => {
    setStored(next);
    window.localStorage.setItem(WIDTH_KEY, String(next));
  };
  const root = useRef<HTMLElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const nodes = [...graph.types.values()];
  const owner = assemblies?.owners.get(origin?.path ?? "");
  const local = nodes.filter(node => dll ? node.name === owner : node.kind !== "unresolved" && declarations(node).some(part => part.path === origin?.path));
  const index = origin?.index ?? 0;
  const current = graph.types.get(trail[trail.length - 1])
    ?? local.find(node => declarations(node).some(part => (dll || part.path === origin?.path) && part.index <= index && index <= part.end))
    ?? local.find(node => graph.edges.some(edge => edge.from === node.name || edge.to === node.name))
    ?? local[0];
  useEffect(() => {
    root.current?.focus();
  }, []);
  /** Centers the last type of a trail, and brings its code up: in the diff, or below the diagram. */
  const centerOn = (next: string[]) => {
    const type = graph.types.get(next[next.length - 1]);
    setTrail(next);
    setSnippet(undefined);
    // A package, DLL or unknown name has no declaration to show.
    if (!type || /^(nuget|assembly|native|unresolved):/.test(type.name)) return;
    if (!corpus.lines.has(type.path)) setSnippet(type);
    else if (type.path !== origin?.path || type.index !== origin.index) onFollow(type.path, type.index);
  };
  const extended = (name: string) => [...(trail.length ? trail : current ? [current.name] : []), name].filter((n, i, all) => n !== all[i - 1]);
  const visit = (name: string) => {
    setGrabFocus(false);
    centerOn(extended(name));
    picker.current?.focus();
  };
  const open = (place: Place) => {
    if (!corpus.lines.has(place.path)) { setSnippet(place); return; }
    setTrail([]);
    setSnippet(undefined);
    setWide(undefined);
    onOpen(place.path, place.index);
  };
  const explore = (name: string) => {
    setWhole(false);
    centerOn(extended(name));
    setGrabFocus(true);
  };
  const location = (place: Place) => {
    const line = sources.lines.get(place.path)?.[place.index];
    return place.path.split("/").pop() + " · L" + (line?.targetLine ?? line?.baseLine);
  };
  return (
    <aside ref={root} tabIndex={-1} aria-label="C# / C++ dependencies"
      style={wide ?? { width }}
      className={(wide ? "fixed inset-x-2 z-40" : "relative ml-2") + " flex shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-xs shadow-pane"}
      onKeyDown={event => {
        if (event.ctrlKey && event.key.toLowerCase() === "p") return;
        if (event.target === root.current && ["j", "k"].includes(event.key.toLowerCase())) return;
        event.stopPropagation();
        if ((event.target as HTMLElement).role === "separator" || event.defaultPrevented) return;
        if (event.key === "Escape") { event.preventDefault(); if (snippet) { setSnippet(undefined); root.current?.focus(); } else if (wide) setWide(undefined); else onClose(); }
        if (event.target instanceof HTMLSelectElement || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:enabled, select")];
        const index = items.indexOf(event.target as HTMLElement);
        event.preventDefault();
        items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }}>
      {!wide && <ResizeHandle ariaLabel="Resize dependencies panel" className="absolute inset-y-0 left-0" direction={-1}
        value={width} min={MIN_WIDTH} max={max} onChange={resize} onReset={() => resize(DEFAULT_WIDTH)} />}
      <header className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2">
        <Network className="size-4 text-primary" /><strong className="flex-1 text-sm">Dependencies</strong>
        {["Nearby", "Everything"].map((mode, i) => (
          <button key={mode} aria-pressed={whole === Boolean(i)} className={control + " px-2 aria-pressed:bg-primary/15 aria-pressed:text-primary"}
            onClick={() => { setWhole(Boolean(i)); setSnippet(undefined); }}>{mode}</button>
        ))}
        <span className="h-4 w-px bg-border" />
        {["Classes", "DLLs"].map((mode, i) => (
          <button key={mode} aria-pressed={dll === Boolean(i)} className={control + " px-2 aria-pressed:bg-primary/15 aria-pressed:text-primary"}
            onClick={() => { setDll(Boolean(i)); setTrail([]); setSnippet(undefined); }}>{mode}</button>
        ))}
        <button className={control} aria-label={wide ? "Restore panel size" : "Fill the window"} title={wide ? "Restore panel size · Esc" : "Fill the window"}
          onClick={() => { const box = root.current!.getBoundingClientRect(); setWide(wide ? undefined : { top: box.top, height: box.height }); }}>
          {wide ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</button>
        <button className={control} aria-label="Close dependencies" onClick={onClose}><X className="size-4" /></button>
      </header>
      <div className="border-b border-border px-3 py-2 text-muted-foreground">
        <p className="truncate" title={origin?.path}>Following · {origin?.path?.split("/").pop() ?? "No file selected"}{" · "}
          {sources.loading ? "Reading repository…" : sources.error ? "Repository unavailable · changed files only"
          : `${sources.count} unchanged files loaded`}
          {sources.remaining > 0 && <button className="ml-2 underline" disabled={sources.loading} onClick={() => { root.current?.focus(); sources.loadMore(); }}>Load more ({sources.remaining})</button>}
        </p>
        {sources.full && <p>Size limit reached · the rest of the repository is not shown</p>}
        {sources.failed > 0 && <p>{sources.failed} files unavailable or too large</p>}
        {!!assemblies?.invalid && <p>Some project definitions could not be read.</p>}
        {graph.omitted > 0 && <p>Skipped {graph.omitted} ambiguous names.</p>}
        {corpus.partial && <p>Some files are missing. {corpus.remaining > 0 &&
          <button className="underline" onClick={() => { root.current?.focus(); corpus.loadMore?.(); }}>Load more</button>}</p>}
      </div>
      {!whole && nodes.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <button aria-label="Back to previous type" className={control + " disabled:opacity-40"}
            disabled={trail.length < 2} onClick={() => { setGrabFocus(false); centerOn(trail.slice(0, -1)); picker.current?.focus(); }}><ArrowLeft className="size-4" /></button>
          <select className="min-w-0 flex-1 rounded border border-input bg-field p-1 font-code" aria-label="Center type"
            ref={picker} value={current?.name ?? ""} onChange={e => visit(e.target.value)}>
            {!current && <option value="" disabled>{dll ? "Select an assembly…" : "Explore another type…"}</option>}
            {nodes.map(node => <option key={node.name} value={node.name}>{node.label ?? node.name} · {node.kind}{corpus.lines.has(node.path) ? "" : " · outside diff"}</option>)}
          </select>
        </div>
      )}
      {corpus.done && whole ? <DependencyDiagram key={String(dll)} graph={graph} changed={corpus.lines} groupOf={groupOf}
        current={current?.name} explore={explore} open={open} location={location} />
        : corpus.done && current ? <NearbyDiagram key={current.name} graph={graph} changed={corpus.lines} groupOf={groupOf} projectOrder={projectOrder} name={current.name}
          grabFocus={grabFocus} onGrabbed={() => setGrabFocus(false)} explore={explore} open={open} location={location} />
        : <p role="status" className="flex-1 p-3">{!corpus.done ? "Reading changed files…"
          : dll ? "No project or native import matched this file. Choose an assembly above."
          : origin && (/\.cs$/i.test(origin.path) || isCpp(origin.path)) ? "No unique types in this file." : "Select a C# or C++ file to see its dependencies."}</p>}
      {snippet && <section className="max-h-[30%] overflow-auto border-t border-border p-2" aria-label="Outside diff">
        <button className={control + " float-right"} aria-label="Close source" onClick={() => { setSnippet(undefined); root.current?.focus(); }}><X className="size-4" /></button>
        <p className="break-all text-muted-foreground">Outside diff · {snippet.path}</p>
        {sources.lines.get(snippet.path)?.slice(Math.max(0, snippet.index - 3), snippet.index + 4).map(line =>
          <pre key={line.targetLine} className={line.targetLine === snippet.index + 1 ? "bg-primary/15" : ""}>{line.targetLine}  {line.text}</pre>)}
      </section>}
      <footer className="border-t border-border p-2 text-2xs text-muted-foreground">{whole ? "Click to follow links · Enter for nearby · Shift+Enter or double-click for code · Arrows move between types · Drag or Shift+arrows move one · Alt+arrows pan · Scroll to zoom · Esc close"
        : "Click to see how it is linked · Double-click or Enter to center and open its file · Shift+Enter for code · Arrows move between types · Esc close"}</footer>
    </aside>
  );
}
