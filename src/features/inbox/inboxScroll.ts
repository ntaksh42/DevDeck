import { INBOX_ROW_HEIGHT } from "./InboxRow";

export type InboxScroll = ReturnType<typeof createInboxScroll>;

/**
 * Scrolling of a list whose selected row opens in place. The open block (the
 * row and its details) is what gets scrolled into view, not the row alone.
 * `InboxListPane` keeps the position current; the view and the key handler
 * scroll through this object.
 */
export function createInboxScroll() {
  let scroller: HTMLElement | null = null;
  let index = 0;
  /** Height of the open row's details; 0 while closed. */
  let detailHeight = 0;
  // Details grow as the conversation loads. The block is kept in view until the user scrolls themselves.
  let following = true;

  const rowTop = () => index * INBOX_ROW_HEIGHT;
  const blockBottom = () => rowTop() + INBOX_ROW_HEIGHT + detailHeight;
  const detailHasFocus = () =>
    !!scroller && scroller.contains(document.activeElement) &&
    !!document.activeElement?.closest("[data-primary-preview='true']");

  /** Scrolls as little as needed to show the block; one too tall for the pane starts below the row before it. */
  function reveal() {
    if (!scroller) return;
    const start = Math.max(0, rowTop() - INBOX_ROW_HEIGHT);
    let top = scroller.scrollTop;
    if (blockBottom() > top + scroller.clientHeight) top = Math.min(start, blockBottom() - scroller.clientHeight);
    top = Math.max(0, Math.min(top, start));
    if (top !== scroller.scrollTop) scroller.scrollTop = top;
  }

  return {
    getScroller: () => scroller,
    setScroller(element: HTMLElement | null) {
      scroller = element;
    },
    /** The user scrolled or clicked: growing details no longer move the list. */
    stopFollowing() {
      following = false;
    },
    reveal,
    /** Another row opened, or the open one closed. */
    open(nextIndex: number, nextHeight: number) {
      index = nextIndex;
      detailHeight = nextHeight;
      following = true;
      reveal();
    },
    /** The open row moved because a sync changed the rows above it: what is being read stays where it is. */
    move(nextIndex: number) {
      const delta = (nextIndex - index) * INBOX_ROW_HEIGHT;
      index = nextIndex;
      if (scroller && delta !== 0 && (scroller.scrollTop > 0 || detailHasFocus())) scroller.scrollTop += delta;
    },
    resize(nextHeight: number) {
      if (nextHeight === detailHeight) return;
      detailHeight = nextHeight;
      if (following && !detailHasFocus()) reveal();
    },
    /** Before focusing a row: a row not opened yet is revealed when it opens. */
    scrollRowIntoView(target: number) {
      if (!scroller || target !== index) return;
      const top = scroller.scrollTop;
      if (rowTop() < top || rowTop() + INBOX_ROW_HEIGHT > top + scroller.clientHeight) reveal();
    },
    /** Pages through the open block without leaving it. */
    page(direction: 1 | -1) {
      if (!scroller) return;
      following = false;
      const top = scroller.scrollTop;
      const step = Math.max(scroller.clientHeight * 0.9 - INBOX_ROW_HEIGHT, 40);
      scroller.scrollTop = direction > 0
        ? Math.min(top + step, Math.max(top, blockBottom() - scroller.clientHeight))
        : Math.max(top - step, Math.min(top, Math.max(0, rowTop() - INBOX_ROW_HEIGHT)));
    },
  };
}
