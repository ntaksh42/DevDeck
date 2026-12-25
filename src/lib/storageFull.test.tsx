import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useColumnVisibility } from "./useColumnVisibility";
import { usePreviewZoom } from "./usePreviewZoom";

// These hooks save from an effect, where an exception takes the whole view down.
beforeEach(() => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
});
afterEach(() => vi.restoreAllMocks());

it("shows columns when the browser storage is full", () => {
  const { result } = renderHook(() =>
    useColumnVisibility({ keys: ["id", "title"], requiredColumns: [], storageKey: "test:columns" }),
  );
  expect(result.current.visibleColumns).toEqual(["id", "title"]);
});

it("zooms the preview when the browser storage is full", () => {
  expect(() => renderHook(() => usePreviewZoom())).not.toThrow();
});
