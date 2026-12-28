import { DIFF_JUMPED, DIFF_ROWS_HELD } from "./useDiffPosition";

/** This long after `scrollend` without a scroll event the scrolling is over: it also comes between two turns of the wheel. */
const IDLE_MS = 200;
/** The same where `scrollend` did not come: a slow frame can hold up the events while the view still glides. */
const LOST_MS = 2000;

/** Back at the same place this often within this time, with no hand on the wheel or a key: the view swings by itself. */
const SWING_VISITS = 4;
const SWING_MS = 5000;

/** Notices a value that goes back and forth between the same places. */
function swingWatch() {
  let visits: { at: number; value: number }[] = [];
  return {
    reset: () => { visits = []; },
    swings: (value: number) => {
      const now = performance.now();
      const last = visits[visits.length - 1];
      if (last && Math.abs(last.value - value) < 1) return false;
      visits = [...visits.filter(({ at }) => now - at < SWING_MS), { at: now, value }];
      return visits.filter((visit) => Math.abs(visit.value - value) < 2).length >= SWING_VISITS;
    },
  };
}

type Pane = {
  users: number;
  moving: boolean;
  pressed: boolean;
  slack: number;
  /** Everything made up for since the reader's last input. */
  sum: number;
  sums: ReturnType<typeof swingWatch>;
  /** Set once the view swings by itself: nothing is made up for until the reader's next input. */
  still: boolean;
  stop: () => void;
};
const INPUTS = ["wheel", "keydown", "pointerdown", "touchstart"] as const;

const panes = new WeakMap<HTMLElement, Pane>();

const spacerOf = (pane: HTMLElement) => pane.querySelector<HTMLElement>(":scope > [data-diff-slack]");

/**
 * Keeps the lines on screen in place after what is above them became `moved`
 * pixels taller, and returns by how much `scrollTop` changed for it; null when
 * it was left alone, because making up for it only led to the next change.
 *
 * This is the only way the diff makes up for heights that were estimated.
 * While the reader scrolls, the browser moves the view on its own thread:
 * setting `scrollTop` then pulls the lines back and forth. The space at the
 * start of the page gives way instead, and `scrollTop` follows once in
 * `settlePane`, when the scrolling is over.
 */
export function holdPane(pane: HTMLElement, moved: number): number | null {
  const state = panes.get(pane);
  if (state && !state.still && !state.pressed && state.sums.swings(state.sum += moved)) keepStill(pane, state);
  if (state?.still) return null;
  const spacer = state?.moving ? spacerOf(pane) : null;
  if (state && spacer) {
    state.slack -= moved;
    spacer.style.marginTop = `${state.slack}px`;
    return 0;
  }
  const from = pane.scrollTop;
  pane.scrollTop += moved;
  return pane.scrollTop - from;
}

function keepStill(pane: HTMLElement, state: Pane): void {
  state.still = true;
  // The browser's own scroll anchoring would go on; see syntax.css.
  pane.toggleAttribute("data-diff-still", true);
}

/** Turns the space given way into `scrollTop`; nothing on screen moves. Also needed before a jump, or the first lines are out of reach. */
export function settlePane(pane: HTMLElement): void {
  const state = panes.get(pane);
  if (!state?.slack) return;
  const { slack } = state;
  const from = pane.scrollTop;
  const anchoring = pane.style.overflowAnchor;
  // The browser would make up for the same change a second time.
  pane.style.overflowAnchor = "none";
  resetPane(pane);
  pane.scrollTop = from - slack;
  const by = pane.scrollTop - from;
  pane.style.overflowAnchor = anchoring;
  pane.dispatchEvent(new CustomEvent(DIFF_ROWS_HELD, { detail: by }));
}

/** Scrolled up into the space itself: it gets smaller with every step, so that the page ends at its first line. */
function trimSlack(pane: HTMLElement, state: Pane): void {
  const by = Math.max(0, pane.scrollTop) - state.slack;
  if (by >= 0) return;
  state.slack += by;
  const spacer = spacerOf(pane);
  if (spacer) spacer.style.marginTop = state.slack ? `${state.slack}px` : "";
  // The lines stay where they are although the view was scrolled.
  pane.dispatchEvent(new CustomEvent(DIFF_ROWS_HELD, { detail: by }));
}

/** Another file is shown: what the last one left is no longer of use. */
export function resetPane(pane: HTMLElement): void {
  const state = panes.get(pane);
  if (!state?.slack) return;
  state.slack = 0;
  const spacer = spacerOf(pane);
  if (spacer) spacer.style.marginTop = "";
}

/** Follows whether the pane is being scrolled, for as long as somebody needs to know. */
export function watchPane(pane: HTMLElement): () => void {
  let state = panes.get(pane);
  if (!state) panes.set(pane, state = start(pane));
  const own = state;
  own.users += 1;
  return () => {
    own.users -= 1;
    if (own.users > 0) return;
    settlePane(pane);
    own.stop();
    panes.delete(pane);
  };
}

function start(pane: HTMLElement): Pane {
  let idle = 0;
  let frame = 0;
  const cancel = () => {
    window.clearTimeout(idle);
    cancelAnimationFrame(frame);
  };
  // After a frame that took long the timer runs before the scroll event that is due.
  const wait = (ms: number) => {
    cancel();
    idle = window.setTimeout(() => { frame = requestAnimationFrame(over); }, ms);
  };
  const onEnd = () => { if (state.moving) wait(IDLE_MS); };
  const over = () => {
    cancel();
    // A scroll bar held still is not let go: moving the page under it would throw the view elsewhere.
    if (state.pressed) return;
    state.moving = false;
    settlePane(pane);
  };
  const tops = swingWatch();
  const onInput = () => {
    tops.reset();
    state.sums.reset();
    state.sum = 0;
    if (!state.still) return;
    state.still = false;
    pane.toggleAttribute("data-diff-still", false);
  };
  // The browser moves the view as soon as the wheel turns; the first scroll event only comes with the next frame.
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey) return;
    wait(state.moving ? LOST_MS : IDLE_MS);
    state.moving = true;
  };
  let lastTop = pane.scrollTop;
  const onScroll = () => {
    const previousTop = lastTop;
    lastTop = pane.scrollTop;
    if (!state.still && !state.pressed && tops.swings(lastTop)) keepStill(pane, state);
    state.moving = true;
    wait("onscrollend" in pane ? LOST_MS : IDLE_MS);
    if (!state.slack) return;
    if (state.slack > 0) return trimSlack(pane, state);
    if (lastTop > 0) return;
    // Lines above are still out of reach. The view has come to a stop here, so `scrollTop` can be set.
    // A jump from beyond the viewport, like dragging the thumb to the start, has no visible rows to preserve.
    if (!state.pressed && previousTop <= pane.clientHeight) return settlePane(pane);
    resetPane(pane);
    pane.dispatchEvent(new CustomEvent(DIFF_JUMPED));
  };
  const onDown = (event: PointerEvent) => { state.pressed = event.target === pane; };
  const release = () => {
    if (!state.pressed) return;
    state.pressed = false;
    wait(IDLE_MS);
  };
  // The release of a scroll bar is not always reported; the next move tells as well.
  // Dragging a border to and fro changes the heights to and fro: that is the reader, not the view swinging.
  const onMove = (event: PointerEvent) => {
    if (event.buttons === 0) release();
    else onInput();
  };
  // Before the listeners that draw rows, which have to know that the pane is moving.
  pane.addEventListener("scroll", onScroll, { passive: true, capture: true });
  pane.addEventListener("scrollend", onEnd);
  pane.addEventListener("wheel", onWheel, { passive: true });
  pane.addEventListener("pointerdown", onDown, { passive: true });
  for (const type of INPUTS) window.addEventListener(type, onInput, { passive: true, capture: true });
  window.addEventListener("pointerup", release);
  window.addEventListener("pointermove", onMove, { passive: true });
  const state: Pane = {
    users: 0, moving: false, pressed: false, slack: 0, sum: 0, sums: swingWatch(), still: false,
    stop: () => {
      cancel();
      pane.toggleAttribute("data-diff-still", false);
      for (const type of INPUTS) window.removeEventListener(type, onInput, { capture: true });
      pane.removeEventListener("scroll", onScroll, { capture: true });
      pane.removeEventListener("scrollend", onEnd);
      pane.removeEventListener("wheel", onWheel);
      pane.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointermove", onMove);
    },
  };
  return state;
}
