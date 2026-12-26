import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DIFF_ROWS_HELD } from "./useDiffPosition";
import { useHoldPlace } from "./useHoldPlace";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("makes up for a file above that is drawn at the same moment as rows of the file being read", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  document.body.innerHTML = '<div id="pane"><div id="page"><section data-diff-section="/a.ts"><p data-diff-line="0"></p></section></div></div>';
  const pane = document.getElementById("pane")!;
  const page = document.getElementById("page")!;
  Object.defineProperties(pane, { clientHeight: { value: 600 }, scrollHeight: { value: 50_000 } });
  pane.scrollTop = 1000;
  /** Where the line is on the page: what is drawn above it pushes it down. */
  let lineAt = 1100;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.diffLine) return new DOMRect(0, lineAt - pane.scrollTop, 100, 16);
    return this === pane ? new DOMRect(0, 0, 100, 600) : new DOMRect(0, -pane.scrollTop, 100, 50_000);
  });
  renderHook(() => useHoldPlace({ current: pane }, { current: page }));

  // The file's own rows are 20 taller than estimated, which it makes up for itself; the file above grew by 960.
  lineAt += 20 + 960;
  page.append(document.createElement("div"));
  pane.scrollTop += 20;
  pane.dispatchEvent(new CustomEvent(DIFF_ROWS_HELD, { detail: 20 }));
  await Promise.resolve();
  expect(lineAt - pane.scrollTop).toBe(100);
});
