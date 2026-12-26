import { fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { expect, it } from "vitest";
import { buildDiffLines } from "./diffModel";
import { SplitScroller } from "./SplitScroller";

const lines = buildDiffLines("a".repeat(300) + "\n", "b".repeat(300) + "\n");

function Harness({ show }: { show: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={rootRef} data-testid="root">
      {show ? <SplitScroller rootRef={rootRef} lines={lines} ratio={0.5} digits="2ch" activeHit={null} /> : null}
    </div>
  );
}

it("clears --diff-x on root when unmounted so remounted views start aligned", () => {
  const { getByTestId, container, rerender } = render(<Harness show />);
  const root = getByTestId("root");
  const scroller = container.querySelector<HTMLElement>("[data-diff-hscroll]") ?? root.querySelector<HTMLElement>("div > div")!;
  Object.defineProperty(scroller, "scrollLeft", { value: 240, configurable: true });
  fireEvent.scroll(scroller);
  expect(root.style.getPropertyValue("--diff-x")).toBe("240px");

  rerender(<Harness show={false} />);
  expect(root.style.getPropertyValue("--diff-x")).toBe("");
});
