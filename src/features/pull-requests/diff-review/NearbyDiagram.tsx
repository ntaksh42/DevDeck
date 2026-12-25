import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowUpRight } from "lucide-react";
import { strongest, type csharpGraph, type Declaration, type Edge, type Place } from "./csharpGraph";
import { LAYER_NODE_H, layerEdges, layerLayout, layerOrder } from "./layerLayout";
import { LinkLegend, LinkMarkers } from "./LinkMarkers";
import { typeLook, typeStatus } from "./typeStatus";
import type { DiffCorpus } from "./prepareDiff";

type Graph = ReturnType<typeof csharpGraph>;
const ring = "outline-none focus-visible:ring-2 focus-visible:ring-ring";
const tone = { added: "text-success", removed: "text-destructive", same: "text-muted-foreground" };
const sign = { added: "+ ", removed: "− ", same: "" };
const folder = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";

/** Drops the part every layer name starts with, such as the name of the solution. */
function shortNames(names: string[]) {
  const parts = names.map(name => name.split("."));
  let same = 0;
  while (names.length > 1 && parts.every(p => p.length > same + 1 && p[same] === parts[0][same])) same++;
  return new Map(names.map((name, i) => [name, parts[i].slice(same).join(".")]));
}

/**
 * A type and what it links to, each in the band of its layer. Layers that use
 * others are on top, so links normally point down.
 */
export function NearbyDiagram({ graph, changed, groupOf, projectOrder, name, grabFocus, onGrabbed, explore, open, location }: {
  graph: Graph; changed: DiffCorpus; groupOf: (type: Declaration) => string; projectOrder: string[]; name: string; grabFocus: boolean;
  /** Focus moves once per request; later centers must not pull it out of the diff. */
  onGrabbed: () => void;
  explore: (name: string) => void; open: (place: Place) => void; location: (place: Place) => string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);
  const [picked, setPicked] = useState(name);
  useLayoutEffect(() => {
    const el = root.current!;
    const observer = new ResizeObserver(() => setWidth(Math.max(320, el.clientWidth - 16)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!grabFocus) return;
    root.current?.querySelector<HTMLElement>("[data-center]")?.focus();
    onGrabbed();
  }, [grabFocus, onGrabbed]);

  const { near, implementing, shown } = useMemo(() => layerEdges(graph.edges, name), [graph, name]);
  const label = (id: string) => graph.types.get(id)?.label ?? id;
  const status = useMemo(() => new Map([...shown].map(id => [id, typeStatus(graph.types.get(id)!, changed, graph.edges)])), [shown, graph, changed]);
  const more = useMemo(() => new Map([...shown].map(id => {
    const links = graph.edges.filter(e => (e.from === id && !shown.has(e.to)) || (e.to === id && !shown.has(e.from)));
    return [id, [...new Map(links.map(e => [e.from === id ? e.to : e.from, e]))]] as const;
  })), [graph, shown]);

  const { layout, bandOf } = useMemo(() => {
    const types = [...shown].map(id => graph.types.get(id)!);
    // With a single project the folders stand in for its layers.
    const single = projectOrder.length <= 1 && !types.some(type => /^(nuget|assembly|native):|\.csproj$/i.test(type.name));
    const band = new Map(types.map(type => [type.name, single && type.kind !== "unresolved" ? folder(type.path) : groupOf(type)]));
    const bandOf = (id: string) => band.get(id)!;
    const present = [...new Set(band.values())];
    const links = [...near, ...implementing].map(e => ({ from: bandOf(e.from), to: bandOf(e.to) }));
    const fixed = projectOrder.filter(p => present.includes(p));
    const order = fixed.length > 1 ? [...fixed, ...present.filter(p => !fixed.includes(p))] : layerOrder(present, links);
    // Changed links first, so they sit closest to the middle.
    const rank = (e: Edge) => e.status === "same" ? 1 : 0;
    const widthOf = (id: string) => {
      const extra = more.get(id)!.length;
      return Math.max(64, (graph.types.get(id)!.label ?? id).length * 7.3 + 22 + (extra ? 14 + String(extra).length * 7 : 0));
    };
    return { bandOf, layout: layerLayout({ center: name, edges: [...near].sort((a, b) => rank(a) - rank(b)), implementing, bandOf, order, widthOf, width }) };
  }, [graph, groupOf, implementing, more, name, near, projectOrder, shown, width]);
  const short = shortNames(layout.bands.map(b => b.name).filter(b => projectOrder.includes(b)));

  /** Moves to the closest type in the arrow's direction. */
  function keyDown(event: KeyboardEvent, id: string) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.shiftKey || id === name) open(graph.types.get(id)!); else explore(id);
    }
    if (!event.key.startsWith("Arrow")) return;
    event.preventDefault();
    const from = layout.nodes.find(n => n.name === id)!;
    const across = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const dir = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const next = layout.nodes.filter(n => across ? n.y === from.y && (n.x - from.x) * dir > 0 : (n.y - from.y) * dir > 0)
      .sort((a, b) => Math.abs(a.y - from.y) - Math.abs(b.y - from.y) || Math.abs(a.x - from.x) - Math.abs(b.x - from.x))[0];
    if (next) root.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(next.name)}"]`)?.focus();
  }

  const active = shown.has(picked) ? picked : name;
  const relations = active === name ? [] : [...near, ...implementing].filter(e => e.from === active || e.to === active);
  const others = more.get(active)!;
  const lit = (edges: Edge[]) => active === name || edges.some(e => e.from === active || e.to === active);
  const pairs = strongest(near);
  return <>
    <LinkLegend />
    <div ref={root} role="group" aria-label="Dependency diagram" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2">
      <div className="relative" style={{ width, height: layout.height }}>
        {layout.bands.map(band => {
          const home = band.name === bandOf(name);
          return <section key={band.name} data-group={band.name} aria-label={band.name} title={band.name}
            className={`absolute inset-x-0 rounded-lg border ${home ? "border-primary/60 bg-primary/10" : "border-input/70 bg-background/70 dark:border-border dark:bg-muted/30"}`} style={{ top: band.y, height: band.height }}>
            <p className={`truncate px-2.5 pt-1 text-xs font-semibold ${home ? "text-link" : "text-foreground dark:text-muted-foreground"}`}>{short.get(band.name) ?? band.name}</p>
          </section>;
        })}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <LinkMarkers />
          {[...layout.lines].sort((a, b) => Number(a.status !== "same") - Number(b.status !== "same")).map(line => (
            // Markers go on each branch, so every branch is a path of its own.
            <g key={line.key} data-edge={line.status} className={tone[line.status]} opacity={lit(line.edges) ? 1 : 0.35}>
              {line.d.split("M").slice(1).map(d => <path key={d} d={"M" + d} fill="none" stroke="currentColor" strokeWidth={line.status === "same" ? 1.4 : 2} strokeLinejoin="round"
                strokeDasharray={line.dashed ? "5 4" : undefined} markerStart={line.holds ? `url(#link-${line.status}-holds)` : undefined} markerEnd={`url(#link-${line.status}-${line.head})`} />)}
            </g>
          ))}
        </svg>
        {layout.nodes.map(node => {
          const type = graph.types.get(node.name)!;
          const state = status.get(node.name)!;
          const extra = more.get(node.name)!.length;
          const center = node.name === name;
          return <button key={node.name} data-node={node.name} data-status={state} data-center={center || undefined} tabIndex={node.name === active ? 0 : -1}
            aria-pressed={node.name === active} aria-label={`${label(node.name)}, ${type.kind}, ${state === "same" ? "unchanged" : state}`}
            title={`${label(node.name)} · ${type.kind}${state === "same" ? "" : " · " + state}${center ? "" : " · double-click to center"}`}
            onFocus={() => setPicked(node.name)} onClick={() => setPicked(node.name)} onDoubleClick={() => center ? open(type) : explore(node.name)} onKeyDown={event => keyDown(event, node.name)}
            className={`absolute rounded bg-card shadow-sm dark:shadow-none ${ring} ${center ? "ring-2 ring-primary" : "aria-pressed:ring-1 aria-pressed:ring-foreground"}`}
            style={{ left: node.x - node.width / 2, top: node.y, width: node.width, height: LAYER_NODE_H }}>
            <span className={`flex h-full items-center justify-center gap-1.5 rounded border px-2 text-xs ${typeLook[state]}`}>
              <span className={`truncate font-code ${center ? "font-bold" : ""} ${type.kind === "interface" ? "italic" : ""} ${state === "removed" ? "line-through" : ""}`}>{label(node.name)}</span>
              {extra > 0 && !center && <span className="shrink-0 tabular-nums text-muted-foreground">+{extra}</span>}
            </span>
          </button>;
        })}
      </div>
    </div>
    <section aria-label="Selected type" className="max-h-[35%] shrink-0 space-y-1 overflow-y-auto border-t border-border bg-card px-3 py-2">
      <div className="flex items-center gap-2">
        <strong className="min-w-0 flex-1 truncate font-code text-sm">{label(active)}</strong>
        {active !== name && <button className={`rounded px-1.5 py-0.5 text-primary hover:bg-accent ${ring}`} onClick={() => explore(active)}>Center</button>}
        <button className={`flex min-w-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-primary hover:bg-accent ${ring}`} aria-label="Open its code" onClick={() => open(graph.types.get(active)!)}>
          <span className="truncate">{location(graph.types.get(active)!)}</span><ArrowUpRight className="size-3 shrink-0" /></button>
      </div>
      {active === name && <p className="text-muted-foreground">Used by {pairs.filter(e => e.to === name).length} · uses {pairs.filter(e => e.from === name).length} · select a type to see how it is linked</p>}
      {relations.map(edge => {
        const text = `${label(edge.from)} ${edge.relation} ${label(edge.to)}${edge.member ? ` as ${edge.member}` : ""}`;
        return <button key={text} aria-label={text + " · open reference"} title={location(edge)} onClick={() => open(edge)}
          className={`flex max-w-full items-center gap-1 rounded text-left hover:underline ${ring} ${edge.status === "same" ? "" : tone[edge.status]}`}>
          <span className="truncate">{sign[edge.status]}{text}</span><ArrowUpRight className="size-3 shrink-0" /></button>;
      })}
      {active !== name && others.length > 0 && <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-muted-foreground">{others.length} more:</span>
        {others.map(([other, link]) => <button key={other} data-more={other} title={`${link.from === active ? "Uses" : "Used by"} ${label(other)} · center it`} onClick={() => explore(other)}
          className={`rounded font-code hover:underline ${ring} ${link.status === "same" ? "text-foreground" : tone[link.status]}`}>{label(other)}</button>)}
      </p>}
    </section>
  </>;
}
