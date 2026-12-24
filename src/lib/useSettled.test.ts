import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSettled } from "./useSettled";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("holds back quick changes until they stop, but not a single one", () => {
  const { result, rerender } = renderHook(({ value }) => useSettled(value, 150), { initialProps: { value: 0 } });
  expect(result.current).toBe(true);
  rerender({ value: 1 });
  expect(result.current).toBe(true);

  for (const value of [2, 3, 4]) {
    act(() => vi.advanceTimersByTime(100));
    rerender({ value });
    expect(result.current).toBe(false);
  }
  act(() => vi.advanceTimersByTime(149));
  expect(result.current).toBe(false);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current).toBe(true);

  act(() => vi.advanceTimersByTime(151));
  rerender({ value: 5 });
  expect(result.current).toBe(true);
});
