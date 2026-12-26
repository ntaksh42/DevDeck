import type { Declaration, Edge } from "./csharpGraph";

export type Point = { x: number; y: number };
export type Box = Point & { name: string; width: number; height: number };
export type OverviewLayout = { nodes: Map<string, Point>; groups: Box[]; width: number; height: number };

export const NODE_W = 176, NODE_H = 30;
const GAP_X = 28, GAP_Y = 40, PAD = 12, TITLE = 24, GROUP_GAP_X = 34, GROUP_GAP_Y = 46;

type Pair = { from: string; to: string };

/** Puts every name below the names that use it. Links that close a cycle are ignored. */
export function layers(names: string[], links: Pair[]): string[][] {
  const next = new Map<string, string[]>(names.map(name => [name, []]));
  for (const { from, to } of links) if (from !== to && next.has(to)) next.get(from)?.push(to);
  const state = new Map<string, "open" | "done">();
  const order: string[] = [];
  const kept = new Map<string, string[]>(names.map(name => [name, []]));
  const incoming = new Set(links.filter(link => link.from !== link.to).map(link => link.to));
  // Start from the names nothing uses, so a cycle is cut at its far end.
  const roots = [...names].sort((a, b) => Number(incoming.has(a)) - Number(incoming.has(b)));
  for (const root of roots) {
    if (state.has(root)) continue;
    state.set(root, "open");
    const stack = [{ name: root, at: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const child = next.get(top.name)![top.at++];
      if (child === undefined) {
        state.set(top.name, "done");
        order.push(top.name);
        stack.pop();
      } else if (state.get(child) !== "open") {
        kept.get(top.name)!.push(child);
        if (!state.has(child)) { state.set(child, "open"); stack.push({ name: child, at: 0 }); }
      }
    }
  }
  const depth = new Map<string, number>(names.map(name => [name, 0]));
  for (const name of order.reverse()) {
    for (const child of kept.get(name)!) depth.set(child, Math.max(depth.get(child)!, depth.get(name)! + 1));
  }
  const rows: string[][] = [];
  for (const name of names) (rows[depth.get(name)!] ??= []).push(name);
  return rows;
}

/** Orders each row by the average position of what it is linked to in the rows above. */
function untangle(rows: string[][], links: Pair[]): string[][] {
  const place = new Map<string, number>();
  return rows.map(row => {
    const score = (name: string) => {
      const above = links.flatMap(l => l.to === name && place.has(l.from) ? [place.get(l.from)!]
        : l.from === name && place.has(l.to) ? [place.get(l.to)!] : []);
      return above.length ? above.reduce((a, b) => a + b, 0) / above.length : 0.5;
    };
    const scores = new Map(row.map(name => [name, score(name)]));
    const sorted = [...row].sort((a, b) => scores.get(a)! - scores.get(b)!);
    sorted.forEach((name, i) => place.set(name, (i + 0.5) / sorted.length));
    return sorted;
  });
}

const wrap = <T,>(row: T[], size: number) =>
  Array.from({ length: Math.ceil(row.length / size) }, (_, i) => row.slice(i * size, (i + 1) * size));

function arrange(groups: Map<string, string[]>, groupRows: string[][], edges: Edge[], columns: number, perRow: number): OverviewLayout {
  const inner = new Map([...groups].map(([group, names]) => {
    const own = new Set(names);
    const links = edges.filter(e => own.has(e.from) && own.has(e.to));
    const rows = untangle(layers(names, links), links).flatMap(row => wrap(row, columns));
    const wide = Math.max(...rows.map(row => row.length));
    return [group, {
      rows, width: wide * (NODE_W + GAP_X) - GAP_X + PAD * 2,
      height: rows.length * (NODE_H + GAP_Y) - GAP_Y + PAD * 2 + TITLE,
    }] as const;
  }));
  const bands = groupRows.flatMap(row => wrap(row, perRow));
  const bandWidth = (band: string[]) => band.reduce((sum, g) => sum + inner.get(g)!.width + GROUP_GAP_X, -GROUP_GAP_X);
  const width = Math.max(...bands.map(bandWidth));
  const nodes = new Map<string, Point>();
  const boxes: Box[] = [];
  let y = 0;
  for (const band of bands) {
    let x = (width - bandWidth(band)) / 2;
    for (const group of band) {
      const box = inner.get(group)!;
      boxes.push({ name: group, x, y, width: box.width, height: box.height });
      box.rows.forEach((row, r) => {
        const start = x + (box.width - row.length * (NODE_W + GAP_X) + GAP_X) / 2;
        row.forEach((name, i) => nodes.set(name, {
          x: start + i * (NODE_W + GAP_X) + NODE_W / 2,
          y: y + PAD + TITLE + r * (NODE_H + GAP_Y) + NODE_H / 2,
        }));
      });
      x += box.width + GROUP_GAP_X;
    }
    y += Math.max(...band.map(group => inner.get(group)!.height)) + GROUP_GAP_Y;
  }
  return { nodes, groups: boxes, width, height: y - GROUP_GAP_Y };
}

/**
 * Lays out every type inside a box for its project, projects that are used by
 * others further down. Tries several column counts and keeps the one that is
 * shown largest in a view of the given shape.
 */
export function overviewLayout(types: Declaration[], edges: Edge[], groupOf: (type: Declaration) => string, view: { width: number; height: number }): OverviewLayout {
  if (!types.length) return { nodes: new Map(), groups: [], width: 0, height: 0 };
  const groups = new Map<string, string[]>();
  const owner = new Map<string, string>();
  for (const type of types) {
    const group = groupOf(type);
    owner.set(type.name, group);
    groups.set(group, [...(groups.get(group) ?? []), type.name]);
  }
  const between = edges.flatMap(e => {
    const from = owner.get(e.from), to = owner.get(e.to);
    return from && to && from !== to ? [{ from, to }] : [];
  });
  const rows = untangle(layers([...groups.keys()], between), between);
  let best: OverviewLayout | undefined, scale = 0;
  for (const columns of [1, 2, 3, 4, 6, 8, 12]) {
    for (const perRow of [1, 2, 3, 5]) {
      const layout = arrange(groups, rows, edges, columns, perRow);
      const fit = Math.min(view.width / layout.width, view.height / layout.height);
      if (!best || fit > scale * 1.02) { best = layout; scale = fit; }
    }
  }
  return best!;
}
