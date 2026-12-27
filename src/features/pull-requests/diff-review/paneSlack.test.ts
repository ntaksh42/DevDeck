import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { holdPane, resetPane, settlePane, watchPane } from "./paneSlack";
import { DIFF_ROWS_HELD } from "./useDiffPosition";

let pane: HTMLElement;
let spacer: HTMLElement;
let unwatch: () => void;
const scrollTo = (top: number) => { pane.scrollTop = top; pane.dispatchEvent(new Event("scroll")); };

beforeEach(() => {
  vi.useFakeTimers();
  pane = document.createElement("div");
  pane.innerHTML = "<div data-diff-slack></div><p></p>";
  spacer = pane.firstElementChild as HTMLElement;
  Object.defineProperty(pane, "clientHeight", { value: 500 });
  unwatch = watchPane(pane);
});
afterEach(() => { unwatch(); vi.useRealTimers(); });

it("moves the view at once while nobody scrolls", () => {
  pane.scrollTop = 5000;
  expect(holdPane(pane, 30)).toBe(30);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([5030, ""]);
});

it("leaves scrollTop alone until the scrolling is over, then catches up once", () => {
  const held = vi.fn();
  pane.addEventListener(DIFF_ROWS_HELD, (event) => held((event as CustomEvent<number>).detail));
  scrollTo(5000);
  expect(holdPane(pane, 30)).toBe(0);
  expect(holdPane(pane, -10)).toBe(0);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([5000, "-20px"]);
  vi.advanceTimersByTime(150);
  scrollTo(4900);
  vi.advanceTimersByTime(150);
  expect(pane.scrollTop).toBe(4900);
  // The events of a slow frame are late: the view can still be gliding.
  vi.advanceTimersByTime(500);
  expect(pane.scrollTop).toBe(4900);
  pane.dispatchEvent(new Event("scrollend"));
  vi.advanceTimersByTime(300);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([4920, ""]);
  expect(held.mock.calls).toEqual([[20]]);
});

it("leaves scrollTop alone from the turn of the wheel on, before the first scroll event", () => {
  pane.scrollTop = 5000;
  pane.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
  expect(holdPane(pane, 30)).toBe(0);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([5000, "-30px"]);
  vi.advanceTimersByTime(300);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([5030, ""]);
});

it("catches up for lines out of reach above only once the view stops at the start", () => {
  scrollTo(5000);
  holdPane(pane, 2000);
  scrollTo(100);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([100, "-2000px"]);
  scrollTo(0);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([2000, ""]);
});

it("discards pending height corrections when jumping straight to zero from over a screen away", () => {
  scrollTo(250_000);
  holdPane(pane, 4320);
  scrollTo(0);
  vi.advanceTimersByTime(2500);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([0, ""]);
});

it("goes to the first line when the scroll bar is dragged to its start", () => {
  pane.dispatchEvent(new MouseEvent("pointerdown"));
  scrollTo(5000);
  holdPane(pane, 2000);
  scrollTo(0);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([0, ""]);
});

it("never shows the space above the first line, and leaves scrollTop alone meanwhile", () => {
  const held = vi.fn();
  pane.addEventListener(DIFF_ROWS_HELD, (event) => held((event as CustomEvent<number>).detail));
  scrollTo(5000);
  holdPane(pane, -300);
  scrollTo(200);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([200, "200px"]);
  scrollTo(0);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([0, ""]);
  expect(held.mock.calls).toEqual([[-100], [-200]]);
});

it("waits for a held scroll bar to be let go", () => {
  pane.dispatchEvent(new MouseEvent("pointerdown"));
  scrollTo(5000);
  holdPane(pane, 30);
  vi.advanceTimersByTime(2000);
  expect(pane.scrollTop).toBe(5000);
  window.dispatchEvent(new MouseEvent("pointerup"));
  vi.advanceTimersByTime(300);
  expect(pane.scrollTop).toBe(5030);
});

it("settles for a jump, and forgets what belonged to another file", () => {
  scrollTo(5000);
  holdPane(pane, 30);
  settlePane(pane);
  expect(pane.scrollTop).toBe(5030);
  holdPane(pane, 30);
  resetPane(pane);
  expect([pane.scrollTop, spacer.style.marginTop]).toEqual([5030, ""]);
});

it("stops making up for heights that go back and forth, until the reader's next input", () => {
  pane.scrollTop = 5000;
  const swing = () => Array.from({ length: 20 }, (_, i) => holdPane(pane, i % 2 ? -40 : 40));
  const done = swing();
  expect(done.filter((by) => by != null).length).toBeLessThan(10);
  expect(done.slice(-10)).toEqual(Array(10).fill(null));
  expect(pane.hasAttribute("data-diff-still")).toBe(true);
  window.dispatchEvent(new Event("wheel"));
  expect(pane.hasAttribute("data-diff-still")).toBe(false);
  expect(holdPane(pane, 40)).toBe(40);
});

it("goes on making up for files that turn out taller and shorter by turns", () => {
  pane.scrollTop = 50_000;
  for (const by of [300, -40, 120, -500, 60, -20, 900, -310, 75, -5]) expect(holdPane(pane, by)).toBe(by);
});

it("keeps making up for heights that go back and forth while a border is dragged", () => {
  pane.scrollTop = 5000;
  for (let i = 0; i < 20; i += 1) {
    window.dispatchEvent(new MouseEvent("pointermove", { buttons: 1 }));
    expect(holdPane(pane, i % 2 ? -40 : 40)).not.toBeNull();
  }
});
