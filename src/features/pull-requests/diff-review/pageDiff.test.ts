import { afterEach, expect, it, vi } from "vitest";
import { pageDiff } from "./pageDiff";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it("enters a file without lines, such as rendered Markdown, once a page of it fills the view", () => {
  document.body.innerHTML = '<div id="pane"><section data-diff-section="/a.ts"><p data-diff-line="0"></p></section><section data-diff-section="/guide.md"><h2>Title</h2></section></div>';
  const pane = document.getElementById("pane")!;
  Object.defineProperties(pane, { clientHeight: { value: 600 }, scrollHeight: { value: 5000 } });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this === pane) return new DOMRect(0, 0, 100, 600);
    return this.dataset.diffSection === "/guide.md" ? new DOMRect(0, 200 - pane.scrollTop, 100, 4800) : new DOMRect(0, -pane.scrollTop, 100, 200);
  });
  const [moveCursor, jumpTo, enter] = [vi.fn(), vi.fn(), vi.fn()];
  pageDiff(pane, "pageDown", "/a.ts", moveCursor, jumpTo, enter);
  expect(enter).toHaveBeenCalledWith("/guide.md");
  enter.mockClear();
  pageDiff(pane, "pageDown", "/guide.md", moveCursor, jumpTo, enter);
  expect(enter).not.toHaveBeenCalled();
  expect(moveCursor).not.toHaveBeenCalled();
  expect(jumpTo).not.toHaveBeenCalled();
});
