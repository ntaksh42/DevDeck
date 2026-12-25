import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { ArrowUpRight, Focus, Minus, Plus } from "lucide-react";
import { strongest, type csharpGraph, type Declaration, type Edge, type Place } from "./csharpGraph";
import { lineStyle } from "./layerLayout";
import { LinkLegend, LinkMarkers } from "./LinkMarkers";
import type { DiffCorpus } from "./prepareDiff";
import { typeLook, typeStatus, type TypeStatus } from "./typeStatus";
import { NODE_H, NODE_W, overviewLayout, type Point } from "./overviewLayout";
import { planRoutes, spread } from "./overviewRoute";

type Graph = ReturnType<typeof csharpGraph>;
const control = "rounded p-1.5 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";
const line = { added: "text-success", removed: "text-destructive", same: "text-muted-foreground" };
const MARGIN = 16;
const clamp = (value: number) => Math.max(0.1, Math.min(3, value));

const linksOf = (edges: Edge[], name: string) => edges.filter(e => e.from === name || e.to === name);
const otherEnd = (edge: Edge, name: string) => edge.from === name ? edge.to : edge.from;

/** Every loaded type, boxed by project, and the links that the pull request changed. */
export function DependencyDiagram({ graph, changed, groupOf, current, explore, open, location }: {
  graph: Graph; changed: DiffCorpus; groupOf: (type: Declaration) => string; current?: string;
 
  explore: (name: string) => void; open: (place: Place) => void; location: (place: Place) => string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 500, height: 500 });
  /** Null follows the size of the panel, showing everything. */
  const [view, setView] = useState<{ x: number; y: number; scale: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [moved, setMoved] = useState<Record<string, Point>>({});
  const drag = useRef<{ id: number; node?: string; start: Point; origin: Point; moved: boolean } | null>(null);

  const { types, edges, alone } = useMemo(() => {
    const known = new Set([...graph.types.values()].filter(type => type.kind !== "unresolved").map(type => type.name));
    const edges = strongest(graph.edges).filter(e => known.has(e.from) && known.has(e.to) && e.from !== e.to);
    const linked = new Set(edges.flatMap(e => [e.from, e.to]));
    const status = (name: string) => typeStatus(graph.types.get(name)!, changed, graph.edges);
    const shown = [...known].filter(name => linked.has(name) || status(name) !== "same");
    return { types: shown.map(name => graph.types.get(name)!), edges, alone: known.size - shown.length };
  }, [graph, changed]);
  const status = useMemo(() => new Map(types.map(type => [type.name, typeStatus(type, changed, edges)])), [types, edges, changed]);
  const changedLinks = useMemo(() => edges.filter(e => e.status !== "same"), [edges]);
  const layout = useMemo(() => spread(overviewLayout(types, edges, groupOf, size), changedLinks), [types, edges, changedLinks, groupOf, size]);
  const position = (name: string) => moved[name] ?? layout.nodes.get(name)!;

  useLayoutEffect(() => {
    const el = viewport.current!;
    const observer = new ResizeObserver(() => { setSize({ width: el.clientWidth, height: el.clientHeight }); setView(null); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scale = Math.min((size.width - MARGIN * 2) / layout.width, (size.height - MARGIN * 2) / layout.height, 1.3);
  const shown = view ?? {
    scale: clamp(scale), x: (size.width - layout.width * clamp(scale)) / 2, y: (size.height - layout.height * clamp(scale)) / 2,
  };
  function zoom(factor: number, at: Point = { x: size.width / 2, y: size.height / 2 }) {
    const next = clamp(shown.scale * factor);
    const ratio = next / shown.scale;
    setView({ scale: next, x: at.x - (at.x - shown.x) * ratio, y: at.y - (at.y - shown.y) * ratio });
  }
  function wheel(event: WheelEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, { x: event.clientX - box.left, y: event.clientY - box.top });
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const button = (event.target as Element).closest<HTMLElement>("button");
    const node = button?.dataset.node;
    if (button && !node) return;
    (button ?? event.currentTarget).setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, node, start: { x: event.clientX, y: event.clientY }, origin: node ? position(node) : shown, moved: false };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const dx = event.clientX - active.start.x, dy = event.clientY - active.start.y;
    if (!active.moved && Math.hypot(dx, dy) < 4) return;
    active.moved = true;
    const { node, origin } = active;
    if (node) setMoved(prev => ({ ...prev, [node]: { x: origin.x + dx / shown.scale, y: origin.y + dy / shown.scale } }));
    else setView({ ...shown, x: origin.x + dx, y: origin.y + dy });
  }
  function release() {
    if (drag.current && !drag.current.moved && !drag.current.node) setPicked(null);
    drag.current = null;
  }
  /** Moves focus to the closest type in the arrow's direction, and into view. */
  function step(name: string, key: string) {
    const from = position(name);
    const across = key === "ArrowLeft" || key === "ArrowRight";
    const sign = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
    let next: string | undefined, best = Infinity;
    for (const other of layout.nodes.keys()) {
      const p = position(other);
      const ahead = (across ? p.x - from.x : p.y - from.y) * sign;
      if (other === name || ahead < 1) continue;
      const distance = ahead + Math.abs(across ? p.y - from.y : p.x - from.x) * (across ? 4 : 2);
      if (distance < best) { best = distance; next = other; }
    }
    if (!next) return;
    const p = position(next);
    const x = shown.x + p.x * shown.scale, y = shown.y + p.y * shown.scale;
    if (x < 0 || y < 0 || x > size.width || y > size.height) {
      setView({ ...shown, x: size.width / 2 - p.x * shown.scale, y: size.height / 2 - p.y * shown.scale });
    }
    setPicked(next);
    viewport.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(next)}"]`)?.focus({ preventScroll: true });
  }
  function keyDown(event: KeyboardEvent, name: string) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.shiftKey) open(graph.types.get(name)!); else explore(name);
    } else if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]!;
      if (event.altKey) setView({ ...shown, x: shown.x - dx * 40, y: shown.y - dy * 40 });
      else if (event.shiftKey) {
        const at = position(name);
        setMoved({ ...moved, [name]: { x: at.x + dx * 10, y: at.y + dy * 10 } });
      } else step(name, event.key);
    }
  }

  const focus = picked && layout.nodes.has(picked) ? picked : null;
  const near = useMemo(() => {
    if (!focus) return null;
    return new Set([focus, ...edges.flatMap(e => e.from === focus ? [e.to] : e.to === focus ? [e.from] : [])]);
  }, [edges, focus]);
  const overall = useMemo(() => planRoutes(layout.nodes, changedLinks, moved).paths, [layout, changedLinks, moved]);
  // The links of the type being followed have the room to themselves: the others fade.
  const followed = useMemo(() => focus ? planRoutes(layout.nodes, linksOf(edges, focus), moved).paths : null, [layout, edges, focus, moved]);
  const seen = new Set(changedLinks);
  // Following a type also brings out its links to the others on screen.
  if (focus) for (const e of linksOf(edges, focus)) if (layout.nodes.has(otherEnd(e, focus))) seen.add(e);
  const touches = (edge: Edge) => !focus || edge.from === focus || edge.to === focus;
  const label = (name: string) => graph.types.get(name)?.label ?? name;
  const target = focus ?? (current && layout.nodes.has(current) ? current : null);
  const selected = target ? graph.types.get(target)! : null;
  const count = (kind: TypeStatus) => types.filter(type => status.get(type.name) === kind).length;
  // Changed links are drawn last, so unchanged ones never cover them.
  const sorted = [...seen].sort((a, b) => Number(a.status !== "same") - Number(b.status !== "same"));
  const tabStop = target ?? types[0]?.name;

  return <>
    <div className="flex flex-wrap items-center gap-x-1 border-b border-border px-2 py-1">
      <button className={control} aria-label="Zoom out" onClick={() => zoom(1 / 1.25)}><Minus className="size-4" /></button>
      <span className="w-10 text-center tabular-nums">{Math.round(shown.scale * 100)}%</span>
      <button className={control} aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus className="size-4" /></button>
      <button className={control} title="Show everything" onClick={() => { setView(null); setPicked(null); setMoved({}); }}><Focus className="size-4" /></button>
      <span className="flex-1" />
      <span className="flex gap-2 whitespace-nowrap">
        <span>{types.length} shown · changed links only</span>
        <span className="text-success">+{count("added")} added</span>
        <span className="text-warning">{count("changed")} changed</span>
        <span className="text-destructive">−{count("removed")} removed</span>
      </span>
    </div>
    <LinkLegend />
    <div ref={viewport} role="group" aria-label="Dependency diagram" className="relative min-h-0 flex-1 cursor-grab touch-none select-none overflow-hidden bg-card active:cursor-grabbing"
      onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={() => { drag.current = null; }} onWheel={wheel}>
      <div className="absolute left-0 top-0 origin-top-left"
        style={{ width: layout.width, height: layout.height, transform: `translate(${shown.x}px, ${shown.y}px) scale(${shown.scale})` }}>
        {layout.groups.map(box => (
          <div key={box.name} data-group={box.name} className="pointer-events-none absolute rounded-lg border border-input/70 bg-background/70 dark:border-border dark:bg-muted/50"
            style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
            <p className="truncate px-3 pt-1.5 text-sm font-semibold text-foreground dark:text-muted-foreground">{box.name}</p>
          </div>
        ))}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          <LinkMarkers />
          {sorted.map(edge => {
            const style = lineStyle(edge);
            const on = touches(edge);
            return <path key={[edge.from, edge.relation, edge.to].join("\n")} data-edge={edge.status} fill="none" stroke="currentColor"
              className={line[edge.status]} strokeWidth={edge.status === "same" && !focus ? 1 : 2}
              opacity={!on ? 0.07 : edge.status === "same" && !focus ? 0.7 : 1}
              strokeDasharray={style.dashed ? "6 4" : undefined}
              d={followed?.get(edge) ?? overall.get(edge)}
              markerStart={style.holds ? `url(#link-${edge.status}-holds)` : undefined} markerEnd={`url(#link-${edge.status}-${style.head})`} />;
          })}
        </svg>
        {types.map(type => {
          const at = position(type.name);
          const state = status.get(type.name)!;
          return <button key={type.name} data-node={type.name} data-status={state} tabIndex={type.name === tabStop ? 0 : -1}
            title={`${label(type.name)} · ${type.kind}${state === "same" ? "" : " · " + state}`}
            aria-label={`${label(type.name)}, ${type.kind}, ${state === "same" ? "unchanged" : state}`}
            aria-current={type.name === current ? "true" : undefined} aria-pressed={type.name === focus}
            onClick={() => setPicked(type.name)} onDoubleClick={() => open(type)} onKeyDown={event => keyDown(event, type.name)}
            className={`absolute cursor-pointer overflow-hidden rounded bg-card shadow-sm outline-none dark:shadow-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-ring aria-[current=true]:ring-2 aria-[current=true]:ring-primary ${near && !near.has(type.name) ? "opacity-25" : ""}`}
            style={{ left: at.x - NODE_W / 2, top: at.y - NODE_H / 2, width: NODE_W, height: NODE_H }}>
            <span className={`flex h-full items-center justify-center rounded border px-1.5 ${typeLook[state]}`}>
              <span className={`truncate font-code text-xs ${type.kind === "interface" ? "italic" : ""} ${state === "removed" ? "line-through" : ""}`}>{label(type.name)}</span>
            </span>
          </button>;
        })}
      </div>
      {!types.length && <p className="absolute inset-x-0 top-1/3 text-center text-muted-foreground">No dependencies in loaded files</p>}
    </div>
    <div className="flex items-center gap-2 border-t border-border px-3 py-2">
      {selected ? <>
        <span className="min-w-0 flex-1 truncate" title={selected.path}><strong className="font-code">{label(selected.name)}</strong>
          {" "}· used by {edges.filter(e => e.to === target).length} · uses {edges.filter(e => e.from === target).length}</span>
        <button className={control + " text-primary"} onClick={() => explore(selected.name)}>Nearby</button>
        <button className={control + " flex items-center gap-1 text-primary"} onClick={() => open(selected)}>{location(selected)} <ArrowUpRight className="size-3" /></button>
      </> : <span className="flex-1 text-muted-foreground">Click a type to follow its links</span>}
      {alone > 0 && <span className="text-muted-foreground">{alone} without links hidden</span>}
    </div>
  </>;
}
