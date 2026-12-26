import { describe, expect, it } from "vitest";
import { toggleColumnFilterValue } from "./columnFilters";

describe("toggleColumnFilterValue", () => {
  it("keeps the filter when a value no longer in the list makes the counts equal", () => {
    const next = toggleColumnFilterValue({ repo: new Set(["Gone"]) }, "repo", "A", ["A", "B"]);
    expect(next.repo).toEqual(new Set(["Gone", "A"]));
  });

  it("goes back to (All) once every listed value is checked", () => {
    const next = toggleColumnFilterValue({ repo: new Set(["Gone", "A"]) }, "repo", "B", ["A", "B"]);
    expect(next).toEqual({});
  });
});
