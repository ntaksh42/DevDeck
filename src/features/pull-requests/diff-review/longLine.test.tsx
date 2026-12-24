import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { DiffCodeText, PLAIN_LINE_CHARS } from "./DiffCodeText";
import type { DiffLine } from "./diffModel";
import { findSearchHits } from "./PrDiffSearchBar";

const code = (text: string): DiffLine => ({ kind: "context", baseLine: 1, targetLine: 1, text });
const draw = (line: DiffLine, more: Partial<Parameters<typeof DiffCodeText>[0]> = {}) => render(
  <DiffCodeText line={line} tokens={undefined} commentRanges={[]} selected={[]} glueLead onCallers={() => {}} {...more} />,
).container;

it("draws a minified line as plain text, and marks only the hits around the active one", () => {
  const line = code("call(a);".repeat(20_000));
  const hits = findSearchHits([line], "call", false);
  expect(hits).toHaveLength(20_000);
  const plain = draw(line);
  expect(plain.textContent).toBe(line.text);
  expect(plain.querySelectorAll("*").length).toBeLessThan(10);

  const searched = draw(line, { hits, activeHit: hits[15_000] });
  expect(searched.textContent).toBe(line.text);
  expect(searched.querySelectorAll("mark").length).toBe(200);
  const active = searched.querySelector<HTMLElement>("mark[aria-current]")!;
  expect([...searched.querySelectorAll("mark")].indexOf(active)).toBe(100);
});

it("still links every function name of a line below that length, across syntax pieces and hits", () => {
  const line = code("call(a);".repeat(PLAIN_LINE_CHARS / 8));
  const hits = findSearchHits([line], "ll(a", false);
  const tokens = line.text.split(/(?<=;)/).flatMap((part) => [{ text: part.slice(0, 2), cls: "x" }, { text: part.slice(2), cls: "y" }]);
  const drawn = draw(line, { hits, tokens });
  expect(drawn.textContent).toBe(line.text);
  expect(drawn.querySelectorAll("mark")).toHaveLength(hits.length);
  // Each name is cut in two by the pieces, and both parts answer Ctrl+Click.
  expect(drawn.querySelectorAll('[title^="Possible callers · call "]')).toHaveLength(2 * hits.length);
});
