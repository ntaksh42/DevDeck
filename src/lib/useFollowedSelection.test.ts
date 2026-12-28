import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useFollowedSelection } from "./useFollowedSelection";

const items = (...ids: number[]) => ids.map((id) => ({ id }));
const visit = (initialProps: { id: number }[]) => renderHook((rows) => useFollowedSelection("kept", rows), { initialProps });

it("selects the item of the last visit, also when the items load later", () => {
  const first = visit(items(1, 2, 3, 4));
  act(() => first.result.current.setSelectedIndex(2));
  first.unmount();
  const cached = visit(items(9, 1, 2, 3, 4));
  expect(cached.result.current.selectedIndex).toBe(3);
  cached.unmount();
  const loading = visit([]);
  loading.rerender(items(8, 9, 1, 2, 3, 4));
  expect(loading.result.current.selectedIndex).toBe(4);
  loading.unmount();
  // The item is gone: the last row, as there are fewer than before.
  expect(visit(items(1, 2)).result.current.selectedIndex).toBe(1);
});
