import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { InsightsTrend } from "./InsightsTrend";

afterEach(cleanup);

it.each([19, 20])("asks to free columns instead of adding only some date columns (%i used)", (used) => {
  render(
    <InsightsTrend
      trend={{ weekStarts: [0], series: [], hasCreated: false, hasResolved: false }}
      rowLabel="State"
      weeks={4}
      onWeeksChange={vi.fn()}
      extraColumns={Array.from({ length: used }, (_, i) => `Custom.F${i}`)}
      onExtraColumnsChange={vi.fn()}
      onOpen={vi.fn()}
    />,
  );
  expect(screen.queryByRole("button", { name: "Add date columns" })).toBeNull();
  expect(screen.getByRole("status").textContent).toContain(`Remove ${used - 17} columns`);
});
