import { useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useScrollToStart } from "./useScrollToStart";

function Preview({ item }: { item: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useScrollToStart(ref, item);
  return <div ref={ref}><div data-primary-preview="true" data-testid="scroller" /></div>;
}

/** One step of a scroll, as the browser reports it. */
function scrollTo(el: HTMLElement, top: number) {
  el.scrollTop = top;
  fireEvent.scroll(el);
}

describe("useScrollToStart", () => {
  it("holds the next item at its start while the last item's scrolling goes on", () => {
    const { rerender } = render(<Preview item="a" />);
    const el = screen.getByTestId("scroller");
    scrollTo(el, 60);
    rerender(<Preview item="b" />);
    expect(el.scrollTop).toBe(0);
    scrollTo(el, 38);
    expect(el.scrollTop).toBe(0);
  });

  it("lets the reader scroll the next item right away", () => {
    const { rerender } = render(<Preview item="a" />);
    const el = screen.getByTestId("scroller");
    scrollTo(el, 60);
    rerender(<Preview item="b" />);
    fireEvent.wheel(el);
    scrollTo(el, 38);
    expect(el.scrollTop).toBe(38);
  });

  it("leaves a jump in the next item alone when nothing was scrolling", () => {
    const { rerender } = render(<Preview item="a" />);
    const el = screen.getByTestId("scroller");
    scrollTo(el, 60);
    fireEvent(el, new Event("scrollend"));
    rerender(<Preview item="b" />);
    scrollTo(el, 38);
    expect(el.scrollTop).toBe(38);
  });
});
