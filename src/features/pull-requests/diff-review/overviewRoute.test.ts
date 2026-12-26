import { expect, it } from "vitest";
import type { Declaration, Edge } from "./csharpGraph";
import { NODE_H, NODE_W, overviewLayout } from "./overviewLayout";
import { planRoutes, spread } from "./overviewRoute";

const type = (name: string): Declaration => ({ name, kind: "class", path: name, index: 0, end: 0 });
const relations = ["has", "uses", "inherits", "implements"] as const, states = ["added", "removed"] as const;
const edge = (from: string, to: string, relation: Edge["relation"] = "uses", status: Edge["status"] = "added"): Edge =>
  ({ from, to, relation, status, path: "", index: 0 });

/** The straight pieces of a path; corners are rounded by at most 5 px. */
function pieces(d: string) {
  let at = [0, 0];
  return [...d.matchAll(/([MLQ])([^MLQ]+)/g)].flatMap(([, command, rest]) => {
    const n = rest.trim().split(" ").map(Number), from = at;
    at = n.slice(-2);
    return command === "L" ? [{ x1: Math.min(from[0], at[0]), x2: Math.max(from[0], at[0]), y1: Math.min(from[1], at[1]), y2: Math.max(from[1], at[1]) }] : [];
  });
}

/** A repeatable graph: some types used by many, some links back up. */
function sample(seed: number, size: number, links: number) {
  let state = seed * 7919 + 1;
  const random = (n: number) => { state = (state * 48271) % 2147483647; return state % n; };
  const types = Array.from({ length: size }, (_, i) => type(`${i % 4}:${i}`));
  const pairs = new Map<string, Edge>();
  for (let i = 0; i < links; i++) {
    const a = random(size), b = random(3) ? random(size) : random(4);
    if (a !== b) pairs.set(`${a} ${b}`, edge(types[a].name, types[b].name, relations[random(4)], states[random(2)]));
  }
  const edges = [...pairs.values()];
  return { edges, layout: spread(overviewLayout(types, edges, t => t.name[0], { width: 900, height: 700 }), edges) };
}

const cases = Array.from({ length: 20 }, (_, seed) => [seed, 8 + seed, 8 + seed * 2]);

it.each(cases)("draws no link behind a type (%i)", (seed, size, links) => {
  const { edges, layout } = sample(seed, size, links);
  for (const [link, d] of planRoutes(layout.nodes, edges).paths) for (const p of pieces(d)) for (const [name, n] of layout.nodes) {
    const inside = p.x2 > n.x - NODE_W / 2 + 1 && p.x1 < n.x + NODE_W / 2 - 1 && p.y2 > n.y - NODE_H / 2 + 1 && p.y1 < n.y + NODE_H / 2 - 1;
    expect(inside, `${link.from} to ${link.to} crosses ${name}`).toBe(false);
  }
});

it.each(cases)("draws no link along one that looks different (%i)", (seed, size, links) => {
  const { edges, layout } = sample(seed, size, links);
  const drawn = [...planRoutes(layout.nodes, edges).paths].map(([link, d]) => ({ link, parts: pieces(d) }));
  const clashes: string[] = [];
  for (const [i, a] of drawn.entries()) for (const b of drawn.slice(i + 1)) {
    if (a.link.status === b.link.status && a.link.relation === b.link.relation) continue;
    for (const p of a.parts) for (const q of b.parts) {
      const flat = p.y1 === p.y2 && q.y1 === q.y2 && Math.abs(p.y1 - q.y1) < 2 && Math.min(p.x2, q.x2) - Math.max(p.x1, q.x1) > 4;
      const upright = p.x1 === p.x2 && q.x1 === q.x2 && Math.abs(p.x1 - q.x1) < 2 && Math.min(p.y2, q.y2) - Math.max(p.y1, q.y1) > 4;
      if (flat || upright) clashes.push(`${flat ? "flat" : "upright"} ${a.link.from}-${a.link.to} on ${b.link.from}-${b.link.to}`);
    }
  }
  expect(clashes).toEqual([]);
});

it("leaves the ends of every link straight", () => {
  for (const [seed, size, links] of cases) {
    const { edges, layout } = sample(seed, size, links);
    for (const d of planRoutes(layout.nodes, edges).paths.values()) {
      const parts = pieces(d);
      for (const end of [parts[0], parts[parts.length - 1]]) {
        expect(end.x1).toBe(end.x2);
        expect(end.y2 - end.y1).toBeGreaterThanOrEqual(8.9);
      }
    }
  }
});

it("keeps links attached to a type that was moved by hand", () => {
  const nodes = new Map([["A", { x: 0, y: 0 }], ["B", { x: 0, y: 70 }], ["C", { x: 0, y: 140 }]]);
  const link = edge("A", "C");
  const d = planRoutes(nodes, [link], { C: { x: 300, y: 200 } }).paths.get(link)!;
  expect(d).toMatch(/^M-3 15 /);
  expect(d).toMatch(/L303 185$/);
});
