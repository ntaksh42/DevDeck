import { strongest, type Edge } from "./csharpGraph";
import { layers } from "./overviewLayout";

export type LayerNode = { name: string; x: number; y: number; width: number };
export type LayerBand = { name: string; y: number; height: number };
export type LayerLine = { key: string; edges: Edge[]; d: string; status: Edge["status"]; dashed: boolean; head: "open" | "hollow"; /** A diamond where the line starts, at the type that holds the other. */ holds: boolean };
export type LayerLayout = { nodes: LayerNode[]; bands: LayerBand[]; lines: LayerLine[]; height: number };

export const LAYER_NODE_H = 30, LAYER_RING = 2;
const EDGE = 16, GAP = 14, TRACK = 8, SLOT = 12, TITLE = 24, BAND_GAP = 10, HEAD = 20;

/** How UML draws a link: held types with a diamond, base types with a triangle, plain uses dashed. */
export function lineStyle(edge: Edge) {
  const base = edge.relation === "implements" || edge.relation === "inherits";
  return {
    dashed: edge.relation !== "has" && edge.relation !== "inherits",
    head: base ? "hollow" as const : "open" as const, holds: edge.relation === "has",
  };
}

const isBase = (edge: Edge) => edge.relation === "implements" || edge.relation === "inherits";

/** Names of the layers from the one that uses others to the one only used. */
export function layerOrder(names: string[], links: { from: string; to: string }[]): string[] {
  return layers(names, links).flat();
}

/** What to draw around a type: its direct links, and who implements the base types it uses. */
export function layerEdges(all: Edge[], center: string) {
  const near = all.filter(e => e.from !== e.to && (e.from === center || e.to === center));
  const shown = new Set([center, ...near.flatMap(e => [e.from, e.to])]);
  const used = new Set(near.filter(e => e.from === center).map(e => e.to));
  const implementing = all.filter(e => e.relation === "implements" && used.has(e.to) && e.from !== center);
  for (const edge of implementing) shown.add(edge.from);
  return { near, implementing, shown };
}

type Item = { name: string; x: number; width: number };
type Row = { band: number; items: Item[]; above: number; below: number; y: number };
type Zone = "above" | "below";
/** A corner of a line: a track beside a row, or the top or bottom edge of its types. */
type Corner = { x: number; row: Row; at: Zone | "top" | "bottom"; track?: number };

/**
 * Layers as bands from top to bottom with the center in its own band. Its links
 * run along one corridor through the middle that no type covers, one line for
 * each kind of link, and branch off beside the row of the type they reach.
 */
export function layerLayout({ center, edges: links, implementing, bandOf, order, widthOf, width }: {
  center: string; edges: Edge[]; implementing: Edge[]; bandOf: (name: string) => string;
  /** Every band to draw, top first. */
  order: string[]; widthOf: (name: string) => number; width: number;
}): LayerLayout {
  const edges = strongest(links);
  const middle = width / 2;
  const home = order.indexOf(bandOf(center));
  const kind = (e: Edge) => [e.from === center ? "uses" : "used", isBase(e) ? e.relation : e.relation === "has" ? "has" : "use", e.status].join(" ");
  const kinds = [...new Set(edges.map(kind))].sort();
  const corridor = kinds.length * SLOT + GAP;
  const linked = new Set(edges.map(e => e.from === center ? e.to : e.from));
  const callers = new Set(edges.filter(e => e.to === center).map(e => e.from));

  const rows: Row[] = [];
  function pack(names: string[], band: number) {
    let row: Row | undefined, left = 0, right = 0;
    const limit = middle - corridor / 2 - EDGE;
    const queue = [...names];
    while (queue.length) {
      const name = queue.shift()!;
      const size = Math.min(widthOf(name), limit);
      if (!row || Math.min(left, right) + size > limit) {
        row = { band, items: [], above: 0, below: 0, y: 0 };
        rows.push(row);
        left = right = 0;
      }
      const toLeft = left <= right;
      const used = toLeft ? left : right;
      const x = middle + (toLeft ? -1 : 1) * (corridor / 2 + used + size / 2);
      row.items.push({ name, x, width: size });
      if (toLeft) left += size + GAP; else right += size + GAP;
    }
  }
  const names = [...linked, ...implementing.map(e => e.from).filter(name => !linked.has(name))].filter((n, i, list) => list.indexOf(n) === i);
  let centerRow!: Row;
  order.forEach((band, i) => {
    const members = names.filter(name => bandOf(name) === band);
    if (i !== home) return pack(members, i);
    const before = members.filter(name => callers.has(name) || !linked.has(name));
    pack(before, i);
    centerRow = { band: i, items: [{ name: center, x: middle, width: Math.min(Math.max(widthOf(center), corridor), width - EDGE * 2) }], above: 0, below: 0, y: 0 };
    rows.push(centerRow);
    pack(members.filter(name => !before.includes(name)), i);
  });
  // Nothing passes the outermost rows, so they close up around the middle.
  for (const row of new Set([rows[0], rows[rows.length - 1]])) {
    if (row === centerRow) continue;
    row.items.sort((a, b) => a.x - b.x);
    let x = middle - (row.items.reduce((sum, item) => sum + item.width + GAP, -GAP)) / 2;
    for (const item of row.items) { item.x = x + item.width / 2; x += item.width + GAP; }
  }

  // Where lines meet a type. Different lines keep apart, so that no arrowhead lies on another.
  const ports = new Map<Item, { x: number; key: string }[]>();
  function port(item: Item, key: string, wanted: number[]) {
    const known = ports.get(item) ?? [];
    const shared = known.find(p => p.key === key);
    if (shared) return shared.x;
    const apart = (x: number) => Math.min(Infinity, ...known.map(p => Math.abs(p.x - x)));
    const x = wanted.find(x => apart(x) >= SLOT) ?? wanted.reduce((best, x) => apart(x) > apart(best) ? x : best);
    ports.set(item, [...known, { x, key }]);
    return x;
  }
  const side = (item: Item) => [0.25, -0.25, 0.4, -0.4, 0].map(part => item.x + item.width * part);
  const both = (name: string) => edges.some(e => e.from === name) && edges.some(e => e.to === name);

  const rowOf = new Map(rows.flatMap(row => row.items.map(item => [item.name, { row, item }] as const)));
  const at = (row: Row) => rows.indexOf(row);
  const track = (row: Row, zone: Zone) => row[zone]++;
  const drawn: { key: string; edges: Edge[]; paths: Corner[][]; status: Edge["status"]; dashed: boolean; head: LayerLine["head"]; holds: boolean }[] = [];

  kinds.forEach((name, slot) => {
    const same = edges.filter(e => kind(e) === name);
    const x = middle + (slot - (kinds.length - 1) / 2) * SLOT;
    const uses = same[0].from === center;
    const paths: Corner[][] = [];
    const byRow = new Map<Row, Item[]>();
    for (const edge of same) {
      const { row, item } = rowOf.get(uses ? edge.to : edge.from)!;
      byRow.set(row, [...(byRow.get(row) ?? []), item]);
    }
    for (const [row, items] of byRow) {
      const down = at(row) > at(centerRow);
      const zone: Zone = down ? "above" : "below";
      const lane = track(row, zone);
      for (const item of items) {
        // Straight ahead when the type lies across the corridor: a small bend would crumple the arrow.
        const ahead = Math.abs(x - item.x) <= item.width / 2 - 10;
        const end = port(item, name, ahead ? [x] : [item.x + (both(item.name) ? (uses ? 1 : -1) * SLOT / 2 : 0)]);
        const path: Corner[] = [
          { x, row: centerRow, at: down ? "bottom" : "top" }, { x, row, at: zone, track: lane },
          { x: end, row, at: zone, track: lane }, { x: end, row, at: down ? "top" : "bottom" },
        ];
        paths.push(uses ? path : path.reverse());
      }
    }
    drawn.push({ key: name, edges: same, paths, status: same[0].status, ...lineStyle(same[0]) });
  });

  const taken = new Map<Row, number[]>();
  function free(row: Row, wanted: number) {
    const blocked: [number, number][] = [
      ...row.items.map(item => [item.x - item.width / 2 - 5, item.x + item.width / 2 + 5] as [number, number]),
      [middle - corridor / 2 + 2, middle + corridor / 2 - 2], ...(taken.get(row) ?? []).map(x => [x - 5, x + 5] as [number, number]),
    ];
    const open = (x: number) => x >= 6 && x <= width - 6 && blocked.every(([from, to]) => x <= from || x >= to);
    const x = [wanted, ...blocked.flat()].filter(open).sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0] ?? 6;
    taken.set(row, [...(taken.get(row) ?? []), x]);
    return x;
  }
  for (const edge of implementing) {
    const from = rowOf.get(edge.from), to = rowOf.get(edge.to);
    if (!from || !to || from.row === centerRow) continue;
    const down = at(to.row) > at(from.row);
    const [near, far]: [Zone, Zone] = down ? ["above", "below"] : ["below", "above"];
    const start = port(from.item, "start", side(from.item)), end = port(to.item, `end ${edge.status}`, side(to.item));
    const path: Corner[] = [{ x: start, row: from.row, at: down ? "bottom" : "top" }];
    if (from.row === to.row) {
      const lane = track(to.row, "above");
      path[0].at = "top";
      path.push({ x: start, row: to.row, at: "above", track: lane }, { x: end, row: to.row, at: "above", track: lane }, { x: end, row: to.row, at: "top" });
    } else {
      let x = start;
      const step = down ? 1 : -1;
      for (let i = at(from.row) + step; i !== at(to.row) + step; i += step) {
        const row = rows[i];
        const next = row === to.row ? end : free(row, x);
        if (next !== x) {
          // The first turn is made beside the row it leaves, later ones and the last beside the row ahead.
          const turn = i === at(from.row) + step && row !== to.row ? { row: from.row, at: far } : { row, at: near };
          const lane = track(turn.row, turn.at);
          path.push({ x, ...turn, track: lane }, { x: next, ...turn, track: lane });
          x = next;
        }
      }
      path.push({ x: end, row: to.row, at: down ? "top" : "bottom" });
    }
    drawn.push({ key: `${edge.from} ${edge.to}`, edges: [edge], paths: [path], status: edge.status, ...lineStyle(edge) });
  }

  // Room for an arrowhead or a diamond between a type and the closest track, also at the center.
  const zone = (row: Row, side: Zone) => row[side] ? HEAD + 4 + (row[side] - 1) * TRACK
    : row !== centerRow ? (side === "above" ? 4 : 10)
    : (side === "above" ? at(row) > 0 : at(row) < rows.length - 1) ? HEAD : 10;
  const bands: LayerBand[] = [];
  let y = 0;
  rows.forEach((row, i) => {
    if (row.band !== rows[i - 1]?.band) {
      if (i) y += BAND_GAP;
      bands.push({ name: order[row.band], y, height: 0 });
      y += TITLE;
    }
    row.y = y + zone(row, "above");
    y = row.y + LAYER_NODE_H + zone(row, "below");
    bands[bands.length - 1].height = y - bands[bands.length - 1].y;
  });
  // The ring around the center would cover the tip of an arrow.
  const height = ({ row, at: side, track: lane = 0 }: Corner) => {
    const ring = row === centerRow ? LAYER_RING : 0;
    return side === "top" ? row.y - ring : side === "bottom" ? row.y + LAYER_NODE_H + ring
      : side === "above" ? row.y - HEAD - lane * TRACK : row.y + LAYER_NODE_H + HEAD + lane * TRACK;
  };
  return {
    nodes: rows.flatMap(row => row.items.map(item => ({ ...item, y: row.y }))),
    bands, height: y,
    lines: drawn.map(({ paths, ...line }) => ({
      ...line, d: paths.map(path => path.map((corner, i) => `${i ? "L" : "M"}${corner.x} ${height(corner)}`).join(" ")).join(" "),
    })),
  };
}
