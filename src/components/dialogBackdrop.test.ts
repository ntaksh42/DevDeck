import { expect, it } from "vitest";

const sources = import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true });

// The window behind a blurred backdrop is blurred again on every frame: typing
// in a dialog took twice as long on a 4K screen, and a second per key without a
// GPU (remote desktop, virtual machines).
it("dims the window behind a dialog without blurring it", () => {
  const blurred = Object.entries(sources)
    .filter(([, source]) => source.split("\n").some((line) => line.includes("fixed inset-0") && line.includes("backdrop-blur")))
    .map(([path]) => path);
  expect(Object.keys(sources).length).toBeGreaterThan(100);
  expect(blurred).toEqual([]);
});
