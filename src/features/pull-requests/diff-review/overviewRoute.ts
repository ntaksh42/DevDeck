import type { Edge } from "./csharpGraph";
import { lineStyle } from "./layerLayout";
import { NODE_H, NODE_W, type OverviewLayout, type Point } from "./overviewLayout";

const HALF = NODE_H / 2;
/** Straight piece at both ends of a link, as long as its arrowhead or diamond. */
const STUB = 14;
const TRACK = 7, LANE = 6, PORT = 11, RADIUS = 5;
/** Closest a link passes beside a type. */
const CLEAR = NODE_W / 2 + 5;

/** Links that look alike and leave the same type run together until they part. */
const look = (edge: Edge) => { const { dashed, head, holds } = lineStyle(edge); return [dashed, head, holds, edge.status].join(); };

type Bundle = { from: number; to: number; track: number; /** Where it comes in from the row above and below. */ above: number[]; below: number[] };
type Plan = { paths: Map<Edge, string>; /** Horizontal tracks needed below each row. */ tracks: Map<number, number> };

/** Draws a line through the points, with its corners rounded. */
function rounded(points: Point[]) {
  const all = points.filter((p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
  const bends = all.filter((p, i) => !i || i === all.length - 1 || !(all[i - 1].x === p.x && all[i + 1].x === p.x));
  return bends.map((p, i) => {
    const before = bends[i - 1], after = bends[i + 1];
    if (!before) return `M${p.x} ${p.y}`;
    if (!after) return `L${p.x} ${p.y}`;
    const near = (q: Point) => {
      const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y), r = Math.min(RADIUS, length / 2);
      return `${p.x + Math.sign(q.x - p.x) * r} ${p.y + Math.sign(q.y - p.y) * r}`;
    };
    return `L${near(before)} Q${p.x} ${p.y} ${near(after)}`;
  }).join(" ");
}

/**
 * Leads links between the rows on tracks of their own and past the types in
 * lanes of their own, so that no two different links lie on each other.
 */
export function planRoutes(nodes: Map<string, Point>, edges: Edge[], moved: Record<string, Point> = {}): Plan {
  const at = (name: string) => moved[name] ?? nodes.get(name)!;
  const heights = [...new Set([...nodes.values()].map(p => p.y))].sort((a, b) => a - b);
  const byHand = (edge: Edge) => Boolean(moved[edge.from] || moved[edge.to]);
  const down = (edge: Edge) => at(edge.to).y > at(edge.from).y;
  const level = (edge: Edge) => Math.abs(at(edge.to).y - at(edge.from).y) < NODE_H;

  // Where links meet a type: one place for each look and direction, ordered by where they go.
  const sides = new Map<string, Map<string, number[]>>();
  const sideKey = (edge: Edge, end: "from" | "to") => `${edge[end]} ${level(edge) || down(edge) === (end === "from") ? "bottom" : "top"}`;
  const portKey = (edge: Edge, end: "from" | "to") => `${end} ${look(edge)}`;
  for (const edge of edges) for (const end of ["from", "to"] as const) {
    const side = sides.get(sideKey(edge, end)) ?? new Map<string, number[]>();
    sides.set(sideKey(edge, end), side);
    side.set(portKey(edge, end), [...(side.get(portKey(edge, end)) ?? []), at(edge[end === "from" ? "to" : "from"]).x]);
  }
  const offsets = new Map([...sides].map(([key, side]) => {
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const order = [...side].sort((a, b) => mean(a[1]) - mean(b[1])).map(([name]) => name);
    const step = order.length > 7 ? PORT : PORT * 2;
    // Types stand in columns: shifting tops against bottoms keeps their links apart.
    const shift = key.endsWith("top") ? 3 : -3;
    return [key, new Map(order.map((name, i) => [name, (i - (order.length - 1) / 2) * step + shift]))];
  }));
  const port = (edge: Edge, end: "from" | "to") => at(edge[end]).x + offsets.get(sideKey(edge, end))!.get(portKey(edge, end))!;

  const taken = new Map<number, number[]>();
  for (const edge of edges) for (const end of ["from", "to"] as const) {
    const row = heights.indexOf(at(edge[end]).y);
    taken.set(row, [...(taken.get(row) ?? []), port(edge, end)]);
  }
  const lanes = new Map<number, { x: number; key: string }[]>();
  function pass(row: number, key: string, wanted: number) {
    const others = [...nodes].filter(([name, p]) => p.y === heights[row] && !moved[name]).map(([, p]) => p.x);
    const known = lanes.get(row) ?? [];
    const clear = (x: number) => others.every(node => Math.abs(node - x) >= CLEAR - 0.01);
    const beside = [row - 1, row + 1].flatMap(next => [...(taken.get(next) ?? []), ...(lanes.get(next) ?? []).filter(lane => lane.key !== key).map(lane => lane.x)]);
    const open = (x: number) => clear(x) && known.every(lane => Math.abs(lane.x - x) >= LANE - 0.01) && beside.every(other => Math.abs(other - x) >= 3 || other === wanted);
    const closest = (xs: number[]) => xs.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
    const wide = [wanted, ...others.flatMap(node => [node - CLEAR, node + CLEAR])];
    const x = closest([...wide, ...known.flatMap(lane => [lane.x - LANE, lane.x + LANE]), ...beside.flatMap(other => [other - 3, other + 3])].filter(open)) ?? closest(wide.filter(clear));
    const own = closest(known.filter(lane => lane.key === key).map(lane => lane.x));
    if (own !== undefined && Math.abs(own - wanted) <= Math.abs(x - wanted) + LANE * 4) return own;
    lanes.set(row, [...known, { x, key }]);
    return x;
  }

  // The way of each link: the places where it crosses from one gap between rows to the next.
  const bundles = new Map<number, Map<string, Bundle>>();
  const ways = new Map<Edge, { xs: number[]; gaps: number[]; key: string }>();
  for (const edge of edges) {
    if (byHand(edge)) continue;
    const key = `${edge.from} ${look(edge)}`;
    const start = heights.indexOf(at(edge.from).y), end = heights.indexOf(at(edge.to).y);
    const gaps: number[] = [], xs = [port(edge, "from")], last = port(edge, "to");
    if (start === end) gaps.push(start);
    else for (let row = start; row !== end; row += end > start ? 1 : -1) {
      gaps.push(end > start ? row : row - 1);
      const next = row + (end > start ? 1 : -1);
      const x = xs[xs.length - 1];
      if (next !== end) xs.push(pass(next, key, x + (last - x) * (heights[next] - heights[row]) / (heights[end] - heights[row])));
    }
    xs.push(last);
    ways.set(edge, { xs, gaps, key });
    gaps.forEach((gap, i) => {
      const own = bundles.get(gap) ?? new Map<string, Bundle>();
      bundles.set(gap, own);
      const low = Math.min(xs[i], xs[i + 1]), high = Math.max(xs[i], xs[i + 1]), known = own.get(key);
      const falling = end > start, level = end === start;
      own.set(key, {
        from: Math.min(low, known?.from ?? low), to: Math.max(high, known?.to ?? high), track: -1,
        above: [...(known?.above ?? []), ...(level ? [xs[i], xs[i + 1]] : [xs[falling ? i : i + 1]])],
        below: [...(known?.below ?? []), ...(level ? [] : [xs[falling ? i + 1 : i]])],
      });
    });
  }
  const tracks = new Map<number, number>();
  for (const [gap, own] of bundles) {
    const rows: Bundle[][] = [];
    const waiting = [...own.values()].sort((a, b) => a.from - b.from);
    // A link coming down where another goes on down has to turn off first.
    const before = (a: Bundle, b: Bundle) => a !== b && a.above.some(x => b.below.some(other => Math.abs(x - other) < 3));
    while (waiting.length) {
      const next = waiting.findIndex(bundle => !waiting.some(other => before(other, bundle)));
      const [bundle] = waiting.splice(Math.max(0, next), 1);
      let track = Math.max(0, ...[...own.values()].filter(other => other.track >= 0 && before(other, bundle)).map(other => other.track + 1));
      while (rows[track]?.some(other => other.from <= bundle.to + TRACK && bundle.from <= other.to + TRACK)) track++;
      bundle.track = track;
      (rows[track] ??= []).push(bundle);
    }
    tracks.set(gap, rows.length);
  }

  function height(gap: number, key: string) {
    const top = heights[gap] + HALF + STUB, count = tracks.get(gap)!, track = bundles.get(gap)!.get(key)!.track;
    if (gap === heights.length - 1) return top + track * TRACK;
    const room = Math.max(0, heights[gap + 1] - HALF - STUB - top);
    const step = count > 1 ? Math.min(TRACK, room / (count - 1)) : 0;
    return top + room / 2 + (track - (count - 1) / 2) * step;
  }
  const paths = new Map(edges.map(edge => {
    const a = { x: port(edge, "from"), y: at(edge.from).y }, b = { x: port(edge, "to"), y: at(edge.to).y };
    const sign = level(edge) || b.y > a.y ? 1 : -1, into = level(edge) ? -1 : sign;
    const from = a.y + sign * HALF, to = b.y - into * HALF;
    const way = ways.get(edge);
    if (!way) {
      // A type dragged by hand gets a plain curve: the rows no longer say what lies between.
      const stub = level(edge) ? STUB : Math.min(STUB, Math.abs(to - from) / 3);
      const y1 = from + sign * stub, y2 = to - into * stub;
      const bend = level(edge) ? [Math.max(y1, y2) + STUB, Math.max(y1, y2) + STUB] : [(y1 + y2) / 2, (y1 + y2) / 2];
      return [edge, `M${a.x} ${from} L${a.x} ${y1} C${a.x} ${bend[0]} ${b.x} ${bend[1]} ${b.x} ${y2} L${b.x} ${to}`] as const;
    }
    const points: Point[] = [{ x: a.x, y: from }];
    way.gaps.forEach((gap, i) => {
      const y = height(gap, way.key);
      points.push({ x: way.xs[i], y }, { x: way.xs[i + 1], y });
    });
    return [edge, rounded([...points, { x: b.x, y: to }])] as const;
  }));
  return { paths, tracks };
}

/** Moves the rows apart where the links between them need more room. */
export function spread(layout: OverviewLayout, edges: Edge[]): OverviewLayout {
  const heights = [...new Set([...layout.nodes.values()].map(p => p.y))].sort((a, b) => a - b);
  const { tracks } = planRoutes(layout.nodes, edges);
  const added = heights.map((y, gap) => {
    const count = tracks.get(gap) ?? 0;
    const room = gap === heights.length - 1 ? layout.height - y - HALF : heights[gap + 1] - y - NODE_H;
    const needed = count ? STUB * 2 + (count - 1) * TRACK : 0;
    return { after: y + HALF + (gap === heights.length - 1 ? 0 : room / 2), extra: Math.max(0, needed - room) };
  });
  const shift = (y: number) => y + added.reduce((sum, gap) => sum + (y > gap.after ? gap.extra : 0), 0);
  return {
    ...layout, height: shift(layout.height),
    nodes: new Map([...layout.nodes].map(([name, p]) => [name, { x: p.x, y: shift(p.y) }])),
    groups: layout.groups.map(box => ({ ...box, y: shift(box.y), height: shift(box.y + box.height) - shift(box.y) })),
  };
}
