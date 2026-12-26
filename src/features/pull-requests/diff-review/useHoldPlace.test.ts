import { expect, it } from "vitest";
import { layOutSections } from "./reviewTestHarness";
import { sectionBelow } from "./useHoldPlace";

it("finds the file at a height without reading the place of every file", () => {
  const pane = document.createElement("div");
  pane.innerHTML = Array.from({ length: 1000 }, (_, index) => `<section data-diff-section="${index}"></section>`).join("");
  layOutSections(pane);
  let reads = 0;
  for (const section of pane.querySelectorAll<HTMLElement>("section")) {
    const place = section.getBoundingClientRect();
    section.getBoundingClientRect = () => { reads += 1; return place; };
  }
  const at = (edge: number) => sectionBelow(pane, edge)?.dataset.diffSection;
  expect(at(0)).toBe("0");
  expect(reads).toBeLessThanOrEqual(10);
  expect(at(299)).toBe("0");
  // A file that ends exactly at the height is above it.
  expect(at(300)).toBe("1");
  expect(at(299_999)).toBe("999");
  expect(at(300_000)).toBeUndefined();
  expect(sectionBelow(document.createElement("div"), 0)).toBeUndefined();
});
