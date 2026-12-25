import { expect, it } from "vitest";
import type { Declaration, Edge } from "./csharpGraph";
import { layers, NODE_H, NODE_W, overviewLayout } from "./overviewLayout";

const type = (name: string): Declaration => ({ name, kind: "class", path: name, index: 0, end: 0 });
const edge = (from: string, to: string): Edge => ({ from, to, relation: "uses", status: "same", path: "", index: 0 });

it("puts users above what they use, even when there is a cycle", () => {
  expect(layers(["C", "B", "A"], [edge("A", "B"), edge("B", "C"), edge("A", "C")])).toEqual([["A"], ["B"], ["C"]]);
  expect(layers(["A", "B", "C"], [edge("A", "B"), edge("B", "C"), edge("C", "B")])).toEqual([["A"], ["B"], ["C"]]);
});

it("keeps every type inside its own project without overlap", () => {
  const types = Array.from({ length: 40 }, (_, i) => type((i % 4) + ":" + i));
  const edges = types.slice(4).map((t, i) => edge(types[i].name, t.name));
  const layout = overviewLayout(types, edges, t => t.name[0], { width: 800, height: 600 });
  expect(layout.nodes.size).toBe(40);
  const nodes = [...layout.nodes];
  for (const [name, p] of nodes) {
    const box = layout.groups.find(g => g.name === name[0])!;
    expect(p.x - NODE_W / 2).toBeGreaterThanOrEqual(box.x);
    expect(p.x + NODE_W / 2).toBeLessThanOrEqual(box.x + box.width);
    expect(p.y + NODE_H / 2).toBeLessThanOrEqual(box.y + box.height);
    for (const [other, q] of nodes) {
      if (other !== name) expect(Math.abs(p.x - q.x) >= NODE_W || Math.abs(p.y - q.y) >= NODE_H).toBe(true);
    }
  }
});

it("uses the shape of the view", () => {
  const types = Array.from({ length: 24 }, (_, i) => type(i % 3 + ":" + i));
  const at = (width: number, height: number) => overviewLayout(types, [], t => t.name[0], { width, height });
  const wide = at(1600, 500), tall = at(400, 1200);
  expect(wide.width / wide.height).toBeGreaterThan(tall.width / tall.height);
});

it("survives a view without any height", () => {
  expect(overviewLayout([type("A")], [], () => "g", { width: 500, height: 0 }).nodes.size).toBe(1);
});
