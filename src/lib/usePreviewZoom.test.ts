import { expect, it, vi } from "vitest";
import { handlePreviewZoomKey } from "./usePreviewZoom";

function press(key: string, keyCode: number) {
  const zoom = { zoomIn: vi.fn(), zoomOut: vi.fn(), resetZoom: vi.fn() };
  const event = { key, keyCode, ctrlKey: true, metaKey: false, altKey: false, preventDefault: vi.fn() };
  return { handled: handlePreviewZoomKey(event, zoom), zoom, event };
}

it.each([
  ["US =", "=", 187],
  ["Japanese + without Shift", ";", 187],
  ["Japanese + with Shift", "+", 187],
  ["numpad +", "+", 107],
])("zooms in with Ctrl and the %s key", (_name, key, keyCode) => {
  const { handled, zoom, event } = press(key, keyCode);
  expect(handled).toBe(true);
  expect(zoom.zoomIn).toHaveBeenCalledTimes(1);
  expect(event.preventDefault).toHaveBeenCalled();
});

it("leaves Ctrl+; on a US layout alone", () => {
  const { handled, zoom, event } = press(";", 186);
  expect(handled).toBe(false);
  expect(zoom.zoomIn).not.toHaveBeenCalled();
  expect(event.preventDefault).not.toHaveBeenCalled();
});
