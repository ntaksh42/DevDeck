import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PaneSplitter } from "./PaneSplitter";
import { SplitDivider } from "./SplitDivider";

function resizeByKeys() {
  const splitter = screen.getByRole("separator");
  for (const key of ["ArrowLeft", "ArrowRight", "Home", "End", "Enter"]) {
    expect(fireEvent.keyDown(splitter, { key, shiftKey: key === "ArrowRight" })).toBe(false);
  }
  expect(fireEvent.keyDown(splitter, { key: "Tab" })).toBe(true);
  fireEvent.doubleClick(splitter);
}

it("resizes the list by keyboard and constrains a drag to the available width", () => {
  const onResize = vi.fn();
  render(<PaneSplitter width={320} max={500} onResize={onResize} />);
  resizeByKeys();
  expect(onResize.mock.calls.flat()).toEqual([304, 384, 240, 500, 288, 288]);
  const bar = screen.getByRole("separator");
  fireEvent.pointerDown(bar, { button: 2 });
  fireEvent.pointerMove(bar, { clientX: 5 });
  fireEvent.pointerDown(bar, { button: 0, clientX: 100 });
  fireEvent.pointerMove(bar, { clientX: 120 });
  fireEvent.pointerMove(bar, { clientX: 900 });
  fireEvent.pointerCancel(bar);
  fireEvent.pointerMove(bar, { clientX: 0 });
  expect(onResize.mock.calls.slice(6).flat()).toEqual([340, 500]);
});

it("uses the same reset width for Enter and double-click in a narrow window", () => {
  const onResize = vi.fn();
  render(<PaneSplitter width={240} max={250} onResize={onResize} />);
  const bar = screen.getByRole("separator");
  fireEvent.keyDown(bar, { key: "Enter" });
  fireEvent.doubleClick(bar);
  expect(onResize.mock.calls.flat()).toEqual([250, 250]);
});

it("moves the split relative to the host and ignores cancelled and zero-width drags", () => {
  const onChange = vi.fn();
  const outer = vi.fn();
  render(<div onMouseDown={outer}><SplitDivider ratio={0.5} onChange={onChange} /></div>);
  resizeByKeys();
  expect(onChange.mock.calls.flat()).toEqual([0.48, 0.6, 0.3, 0.7, 0.5, 0.5]);
  const bar = screen.getByRole("separator");
  fireEvent.mouseDown(bar);
  expect(outer).not.toHaveBeenCalled();
  fireEvent.pointerDown(bar, { button: 2 });
  fireEvent.pointerMove(bar, { clientX: 10 });
  fireEvent.pointerDown(bar, { button: 0 });
  fireEvent.pointerMove(bar, { clientX: 10 });
  bar.parentElement!.getBoundingClientRect = () => new DOMRect(100, 0, 200, 10);
  fireEvent.pointerMove(bar, { clientX: 180 });
  fireEvent.pointerUp(bar);
  fireEvent.pointerMove(bar, { clientX: 230 });
  fireEvent.pointerDown(bar, { button: 0 });
  fireEvent.pointerMove(bar, { clientX: 400 });
  fireEvent.pointerCancel(bar);
  fireEvent.pointerMove(bar, { clientX: 5 });
  expect(onChange.mock.calls.slice(6).flat()).toEqual([0.4, 0.7]);
});
