import { expect, it } from "vitest";
import type { Edge } from "./csharpGraph";
import { LAYER_NODE_H, LAYER_RING, layerEdges, layerLayout, layerOrder } from "./layerLayout";

const edge = (from: string, to: string, relation: Edge["relation"] = "uses", status: Edge["status"] = "same"): Edge =>
  ({ from, to, relation, status, path: "", index: 0 });
const bandOf = (name: string) => name.split(".")[0];

function build(all: Edge[], center: string, order: string[], width = 640) {
  const { near, implementing } = layerEdges(all, center);
  return layerLayout({ center, edges: near, implementing, bandOf, order, widthOf: name => name.length * 8 + 20, width });
}

/** Every straight piece of a line, as boxes. */
function pieces(d: string) {
  return d.split("M").slice(1).flatMap(path => {
    const points = path.split("L").map(p => p.trim().split(" ").map(Number));
    return points.slice(1).map(([x, y], i) => ({ x1: Math.min(x, points[i][0]), x2: Math.max(x, points[i][0]), y1: Math.min(y, points[i][1]), y2: Math.max(y, points[i][1]) }));
  });
}

it("orders layers from user to used", () => {
  expect(layerOrder(["Domain", "Api", "App"], [{ from: "Api", to: "App" }, { from: "App", to: "Domain" }])).toEqual(["Api", "App", "Domain"]);
});

it("adds who implements the interfaces in use, and nothing further away", () => {
  const { shown } = layerEdges([edge("App.A", "Dom.I"), edge("Inf.Sql", "Dom.I", "implements"), edge("Inf.Sql", "Inf.Db"), edge("Api.C", "App.A")], "App.A");
  expect([...shown].sort()).toEqual(["Api.C", "App.A", "Dom.I", "Inf.Sql"]);
});

it("places callers above and used types below, inside their layer", () => {
  const { nodes, bands } = build([edge("Api.C", "App.A"), edge("App.B", "App.A"), edge("App.A", "App.I"), edge("App.A", "Dom.D")], "App.A", ["Api", "App", "Dom"]);
  const y = (name: string) => nodes.find(n => n.name === name)!.y;
  expect([y("Api.C"), y("App.B"), y("App.A"), y("App.I"), y("Dom.D")]).toEqual([...nodes.map(n => n.y)].sort((a, b) => a - b));
  for (const node of nodes) {
    const band = bands.find(b => b.name === bandOf(node.name))!;
    expect(node.y).toBeGreaterThan(band.y);
    expect(node.y + LAYER_NODE_H).toBeLessThan(band.y + band.height);
  }
});

it.each([400, 640, 1200])("never draws a line behind a type (%i px)", width => {
  const all = [
    ...Array.from({ length: 9 }, (_, i) => edge(`Api.Caller${i}`, "App.Center", "calls", i % 3 ? "same" : "added")),
    ...Array.from({ length: 14 }, (_, i) => edge("App.Center", `${i % 2 ? "App" : "Dom"}.IThing${i}`, "uses", i % 4 ? "same" : "removed")),
    ...Array.from({ length: 6 }, (_, i) => edge(`Inf.Implementation${i}`, `${i % 2 ? "App" : "Dom"}.IThing${i}`, "implements")),
  ];
  const { nodes, lines } = build(all, "App.Center", ["Api", "Inf", "App", "Dom"], width);
  expect(nodes).toHaveLength(30);
  for (const node of nodes) {
    expect(node.x - node.width / 2).toBeGreaterThanOrEqual(0);
    expect(node.x + node.width / 2).toBeLessThanOrEqual(width);
    for (const other of nodes) {
      if (other !== node && other.y === node.y) expect(Math.abs(other.x - node.x)).toBeGreaterThanOrEqual((other.width + node.width) / 2);
    }
    for (const line of lines) for (const p of pieces(line.d)) {
      const inside = p.x2 > node.x - node.width / 2 + 1 && p.x1 < node.x + node.width / 2 - 1 && p.y2 > node.y + 1 && p.y1 < node.y + LAYER_NODE_H - 1;
      expect(inside, `${line.key} crosses ${node.name}`).toBe(false);
    }
  }
});

it("starts and ends every link at the center, however many kinds there are", () => {
  const status = ["same", "added", "removed"] as const;
  const all = status.flatMap(s => [
    edge(`Api.${s}`, "App.A", "uses", s), edge(`Api.sub${s}`, "App.A", "inherits", s),
    edge("App.A", `Dom.${s}`, "uses", s), edge("App.A", `Dom.base${s}`, "implements", s),
  ]);
  const { near } = layerEdges(all, "App.A");
  const { nodes, lines } = layerLayout({ center: "App.A", edges: near, implementing: [], bandOf, order: ["Api", "App", "Dom"], widthOf: () => 64, width: 640 });
  const center = nodes.find(n => n.name === "App.A")!;
  expect(lines).toHaveLength(12);
  for (const line of lines) {
    const points = line.d.split(/[ML]/).filter(Boolean).map(p => p.trim().split(" ").map(Number));
    expect(points.some(([x, y]) => (y === center.y - LAYER_RING || y === center.y + LAYER_NODE_H + LAYER_RING) && Math.abs(x - center.x) <= center.width / 2)).toBe(true);
  }
});

it("draws one line for a held type that is called too, with a diamond at its owner", () => {
  const { lines } = build([edge("App.A", "Dom.Held", "calls"), edge("App.A", "Dom.Held", "has"), edge("App.A", "Dom.Used"), edge("App.A", "Dom.Base", "inherits"), edge("App.A", "Dom.I", "implements")], "App.A", ["App", "Dom"]);
  const styles = lines.map(l => [l.holds, l.dashed, l.head].join());
  expect(styles.sort()).toEqual(["false,false,hollow", "false,true,hollow", "false,true,open", "true,false,open"]);
});

it.each([360, 520, 640, 1200])("leaves room for every arrowhead and diamond (%i px)", width => {
  const status = ["same", "added", "removed"] as const, relation = ["has", "uses", "inherits"] as const;
  const sets = Array.from({ length: 60 }, (_, seed) => [
    ...Array.from({ length: seed % 5 }, (_, i) => edge(`${i % 2 ? "Api" : "App"}.Caller${i}`, "App.A", relation[(seed + i) % 3], status[(seed + i) % 3])),
    ...Array.from({ length: seed % 7 }, (_, i) => edge("App.A", `${i % 3 ? "Dom" : "App"}.IThing${i}`, relation[(seed + i) % 2], status[i % 3])),
    ...Array.from({ length: seed % 4 }, (_, i) => edge(`Inf.Impl${i}`, `${i % 3 ? "Dom" : "App"}.IThing${i}`, "implements", status[i % 3])),
    ...Array.from({ length: seed % 3 }, (_, i) => edge(`Inf.More${i}`, "App.IThing0", "implements", status[i])),
    edge("App.A", "Dom.Both", "has"), edge("Dom.Both", "App.A", "uses", status[seed % 3]),
  ]);
  for (const [seed, all] of sets.entries()) for (const order of [["Api", "Inf", "App", "Dom"], ["Api", "App", "Dom", "Inf"]]) {
    const { lines } = build(all, "App.A", order, width);
    const tips = new Map<string, { x: number; y: number; style: string }>();
    for (const line of lines) for (const path of line.d.split("M").slice(1)) {
      const raw = path.split("L").map(p => p.trim().split(" ").map(Number));
      // Corners on a straight line are no bends.
      const points = raw.filter(([x, y], i) => !i || i === raw.length - 1 || !(x === raw[i - 1][0] && x === raw[i + 1][0]) && !(x === raw[i - 1][0] && y === raw[i - 1][1]));
      const piece = (a: number[], b: number[]) => { expect(a[0]).toBe(b[0]); return Math.abs(a[1] - b[1]); };
      expect(piece(points[points.length - 1], points[points.length - 2]), `${seed} ${line.key} head`).toBeGreaterThanOrEqual(16);
      if (line.holds) expect(piece(points[0], points[1]), `${seed} ${line.key} diamond`).toBeGreaterThanOrEqual(16);
      const [x, y] = points[points.length - 1], style = `${line.head} ${line.status}`;
      tips.set([x, y, style].join(), { x, y, style });
      if (line.holds) tips.set([...points[0], "holds"].join(), { x: points[0][0], y: points[0][1], style: "holds" });
    }
    const list = [...tips.values()];
    for (const a of list) for (const b of list) if (a !== b && a.y === b.y && a.style !== b.style) {
      expect(Math.abs(a.x - b.x), `${seed} ${a.style} on ${b.style}`).toBeGreaterThanOrEqual(10);
    }
  }
});
