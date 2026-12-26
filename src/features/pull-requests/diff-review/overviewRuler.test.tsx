import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PrDiffOverview } from "./PrDiffOverview";
import type { DiffLine } from "./diffModel";

const lines: DiffLine[] = Array.from({ length: 20 }, (_, i) => ({
  kind: i === 0 ? "del" : i < 5 ? "add" : "context",
  baseLine: i === 0 || i >= 5 ? i + 1 : null,
  targetLine: i === 0 ? null : i + 1,
  text: "line " + i,
}));
const props = { lines, threadLines: [1, 4], cursor: 1, split: false };

afterEach(() => vi.unstubAllGlobals());

function setup(height: number) {
  let measure: FrameRequestCallback;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { measure = cb; return 1; });
  const pane = document.createElement("div");
  pane.getBoundingClientRect = () => new DOMRect(0, 0, 50, 100);
  Object.defineProperties(pane, { clientHeight: { value: 100 }, scrollHeight: { value: height } });
  for (const [index, y] of [-25, 5, 25, 45, 110].entries()) {
    const row = document.createElement("div");
    row.dataset.diffLine = String(index);
    row.getBoundingClientRect = () => new DOMRect(0, y, 50, 20);
    pane.append(row);
  }
  const onJump = vi.fn();
  const { container } = render(<PrDiffOverview {...props} scrollRef={{ current: pane }} onJump={onJump} />);
  const ruler = container.querySelector<HTMLElement>("[data-diff-overview]")!;
  ruler.getBoundingClientRect = pane.getBoundingClientRect;
  const frame = () => act(() => measure(0));
  frame();
  return { pane, ruler, onJump, frame };
}

it("lines up a short file's marks with the visible rows and ignores hidden lines", () => {
  const { ruler, pane, frame, onJump } = setup(100);
  expect(ruler.querySelector("[data-viewport]")).toBeNull();
  const marks = ruler.querySelectorAll<HTMLElement>('[data-lane="add"] span');
  expect(marks[0].style.top).toBe("5px");
  expect(marks[0].style.height).toBe("60px");
  expect(ruler.querySelectorAll(".bg-warning")).toHaveLength(1);
  fireEvent.click(ruler, { clientY: 53 });
  expect(onJump).toHaveBeenCalledWith(3);
  fireEvent.scroll(pane);
  frame();
  pane.replaceChildren();
  fireEvent.scroll(pane);
  frame();
  expect(ruler.querySelector("[data-viewport]")).toBeNull();
});

it("scales a tall file, snaps near changes and leaves distant jumps alone", () => {
  vi.stubGlobal("ResizeObserver", undefined);
  const { ruler, onJump } = setup(400);
  const viewport = ruler.querySelector<HTMLElement>("[data-viewport]")!;
  expect(viewport.style.top).toBe("5%");
  expect(viewport.style.height).toBe("15%");
  expect(fireEvent.mouseDown(ruler)).toBe(false);
  fireEvent.click(ruler, { clientY: 0 });
  expect(onJump).toHaveBeenLastCalledWith(0);
  fireEvent.click(ruler, { clientY: 16 });
  expect(onJump).toHaveBeenLastCalledWith(1);
  fireEvent.click(ruler, { clientY: 99 });
  expect(onJump).toHaveBeenLastCalledWith(19);
});

it("renders no strip for an empty file and supports an unmounted pane", () => {
  const input = { ...props, onJump: vi.fn(), scrollRef: { current: null }, split: true };
  const { rerender, container } = render(<PrDiffOverview {...input} lines={[]} cursor={null} />);
  expect(container.firstChild).toBeNull();
  rerender(<PrDiffOverview {...input} cursor={99} />);
  expect(container.querySelector("[data-diff-overview]")).toBeTruthy();
  rerender(<PrDiffOverview {...input} cursor={null} lines={lines.slice(5)} />);
  const ruler = container.querySelector<HTMLElement>("[data-diff-overview]")!;
  ruler.getBoundingClientRect = () => new DOMRect(0, 0, 20, 100);
  fireEvent.click(ruler, { clientY: 0 });
  expect(input.onJump).toHaveBeenCalledWith(0);
});
