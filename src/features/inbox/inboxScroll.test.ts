import { beforeEach, describe, expect, it } from "vitest";
import { createInboxScroll } from "./inboxScroll";
import { INBOX_ROW_HEIGHT as ROW } from "./InboxRow";

const VIEW = 400;
let scroller: HTMLElement;
let scroll: ReturnType<typeof createInboxScroll>;

beforeEach(() => {
  scroller = document.createElement("div");
  Object.defineProperty(scroller, "clientHeight", { value: VIEW });
  document.body.replaceChildren(scroller);
  scroll = createInboxScroll();
  scroll.setScroller(scroller);
});

describe("createInboxScroll", () => {
  it("scrolls just enough to show the opened row with its details", () => {
    scroll.open(1, 200);
    expect(scroller.scrollTop).toBe(0);
    scroll.open(9, 200);
    expect(scroller.scrollTop).toBe(10 * ROW + 200 - VIEW);
  });

  it("starts one row above a block taller than the list, and pages to its end and back", () => {
    scroll.open(5, 900);
    expect(scroller.scrollTop).toBe(4 * ROW);
    scroll.page(1);
    expect(scroller.scrollTop).toBeGreaterThan(4 * ROW);
    for (let i = 0; i < 9; i++) scroll.page(1);
    expect(scroller.scrollTop).toBe(6 * ROW + 900 - VIEW);
    for (let i = 0; i < 9; i++) scroll.page(-1);
    expect(scroller.scrollTop).toBe(4 * ROW);
  });

  it("follows details that grow until the user scrolls", () => {
    scroll.open(5, 100);
    scroll.resize(300);
    const followed = 6 * ROW + 300 - VIEW;
    expect(scroller.scrollTop).toBe(followed);
    scroll.stopFollowing();
    scroll.resize(500);
    expect(scroller.scrollTop).toBe(followed);
  });

  it("keeps what is being read in place when rows are added above", () => {
    scroll.open(9, 200);
    const before = scroller.scrollTop;
    scroll.move(11);
    expect(scroller.scrollTop).toBe(before + 2 * ROW);
  });

  it("leaves the list alone when the open row is already visible", () => {
    scroll.open(2, 900);
    scroller.scrollTop = 60;
    scroll.scrollRowIntoView(2);
    expect(scroller.scrollTop).toBe(60);
    // Another row is revealed when it opens, not before.
    scroll.scrollRowIntoView(40);
    expect(scroller.scrollTop).toBe(60);
    scroller.scrollTop = 500;
    scroll.scrollRowIntoView(2);
    expect(scroller.scrollTop).toBe(ROW);
  });
});
