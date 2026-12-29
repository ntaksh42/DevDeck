import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DIFF_ROWS_HELD } from "./useDiffPosition";
import { watchPane } from "./paneSlack";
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

it("does not add negative slack when content below the view shrinks at the end", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  document.body.innerHTML = '<div id="pane"><div data-diff-slack></div><div id="page"><p data-diff-line="0"></p></div></div>';
  const pane = document.getElementById("pane")!;
  const page = document.getElementById("page")!;
  const spacer = pane.querySelector<HTMLElement>("[data-diff-slack]")!;
  let scrollHeight = 6604;
  const clientHeight = 594;
  Object.defineProperties(pane, {
    clientHeight: { value: clientHeight },
    scrollHeight: { get: () => scrollHeight },
  });
  pane.scrollTop = scrollHeight - clientHeight;
  const lineAt = 6010;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.diffLine) return new DOMRect(0, lineAt - pane.scrollTop, 100, 16);
    return this === pane ? new DOMRect(0, 0, 100, clientHeight) : new DOMRect(0, -pane.scrollTop, 100, scrollHeight);
  });
  const unwatch = watchPane(pane);
  renderHook(() => useHoldPlace({ current: pane }, { current: page }));

  // Start scrolling so holdPane would adjust spacer.style.marginTop if called.
  pane.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
  // Content below the top line shrinks by 50px; the browser clamps scrollTop down by 50px.
  scrollHeight -= 50;
  pane.scrollTop = scrollHeight - clientHeight;
  page.style.paddingBottom = "150px";
  await Promise.resolve();

  expect(spacer.style.marginTop).toBe("");
  expect(pane.scrollTop).toBe(scrollHeight - clientHeight);
  unwatch();
});

it("ignores slack and --diff-x style mutations when watching a single file", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  document.body.innerHTML = '<div id="pane"><div data-diff-slack></div><div id="page"><p data-diff-line="0"></p></div></div>';
  const pane = document.getElementById("pane")!;
  const page = document.getElementById("page")!;
  const spacer = pane.querySelector<HTMLElement>("[data-diff-slack]")!;
  Object.defineProperties(pane, { clientHeight: { value: 600 }, scrollHeight: { value: 5000 } });
  pane.scrollTop = 1000;
  let lineAt = 1100;
  const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.diffLine) return new DOMRect(0, lineAt - pane.scrollTop, 100, 16);
    return this === pane ? new DOMRect(0, 0, 100, 600) : new DOMRect(0, -pane.scrollTop, 100, 5000);
  });
  renderHook(() => useHoldPlace({ current: pane }, { current: page }));
  rectSpy.mockClear();

  // Changes from paneSlack or SplitScroller horizontal panning must not run hold().
  spacer.style.marginTop = "-20px";
  page.style.setProperty("--diff-x", "120px");
  pane.style.overflowAnchor = "none";
  await Promise.resolve();
  expect(rectSpy).not.toHaveBeenCalled();

  // A real layout style mutation still triggers hold().
  lineAt += 40;
  page.style.paddingTop = "40px";
  await Promise.resolve();
  expect(pane.scrollTop).toBe(1040);
});
