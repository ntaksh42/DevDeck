import { diffArrays } from "diff";
import { expect, it } from "vitest";
import { matchLines } from "./matchLines";
import { matchRoughly } from "./matchRoughly";

function randomFrom(seed: number) {
  let state = seed;
  return (below: number) => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16) % below;
}
const list = (length: number, item: (at: number) => number) => Array.from({ length }, (_, at) => item(at));

function expectValid(pairs: [number, number][], old: unknown[], current: unknown[]) {
  pairs.forEach(([from, to], at) => {
    expect(old[from]).toBe(current[to]);
    if (at > 0) expect(from > pairs[at - 1][0] && to > pairs[at - 1][1]).toBe(true);
  });
}

it("finds as many common items as the full comparison in short lists", () => {
  const random = randomFrom(3);
  for (let round = 0; round < 300; round += 1) {
    const old = list(random(30), () => random(6));
    const current = list(random(30), () => random(6));
    const pairs = matchRoughly(old, current);
    expectValid(pairs, old, current);
    const most = diffArrays(old, current).reduce((sum, part) => sum + (part.added || part.removed ? 0 : part.value.length), 0);
    expect(pairs.length).toBe(most);
  }
});

it("matches a long file of repeated lines in another order without taking minutes", () => {
  const random = randomFrom(7);
  const line = () => `statement ${random(40)};`;
  const old = Array.from({ length: 20_000 }, line);
  const current = Array.from({ length: 20_000 }, line);
  const started = performance.now();
  const pairs = matchLines(old, current);
  // In full this takes minutes; a slow machine needs a second or two.
  expect(performance.now() - started).toBeLessThan(10_000);
  expectValid(pairs, old, current);
  expect(pairs.length).toBeGreaterThan(4_000);
});

it("keeps the unchanged part of a long file around a rewritten one", () => {
  const random = randomFrom(11);
  const same = (name: string) => Array.from({ length: 8_000 }, (_, at) => `${name} ${at}`);
  const mixed = () => Array.from({ length: 6_000 }, () => `mixed ${random(30)}`);
  const old = ["old", ...same("a"), ...mixed(), ...same("b"), "old"];
  const current = ["new", ...same("a"), ...mixed(), ...same("b"), "new"];
  const kept = new Set(matchLines(old, current).map(([from]) => old[from]));
  expect([...same("a"), ...same("b")].filter((text) => !kept.has(text))).toEqual([]);
});
