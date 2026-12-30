import { useRef } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { buildDiffLines } from "./diffModel";
import { ReviewAgentPanel, askAgentAbout } from "./ReviewAgentPanel";
import { useDiffWindow } from "./useDiffWindow";
import { computeRowWindow, ESTIMATED_ROW_HEIGHT as ROW, holdsRow, MAX_OVERSCAN_ROWS, OVERSCAN_ROWS, overscanRows, REFILL_ROWS, refillRows, RowHeights, URGENT_ROWS } from "./diffWindow";

const later = vi.hoisted(() => ({ hold: false, run: [] as (() => void)[] }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return { ...react, startTransition: (draw: () => void) => (later.hold ? void later.run.push(draw) : react.startTransition(draw)) };
});
const agent = vi.hoisted(() => ({ shown: false, open: vi.fn(), release: vi.fn() }));
vi.mock("@/components/agent/agentSubject", () => ({ openAgentPanel: agent.open }));
vi.mock("@/components/agent/AgentPanelHost", () => ({ AgentPanelContent: () => <input /> }));
vi.mock("@/components/agent/agentPanelStore", () => ({
  isAgentPanelShown: () => agent.shown,
  registerDockHost: () => agent.release,
  useAgentPanelState: () => ({}),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("quotes a deletion and a mixed range with the original signs", () => {
  const pr = demoReviewPullRequests()[0];
  const lines = buildDiffLines("a\nb", "x\nb");
  askAgentAbout(pr, "/file", []);
  expect(agent.open).not.toHaveBeenCalled();
  askAgentAbout(pr, "/file", lines.slice(0, 1));
  expect(agent.open.mock.calls[0][0].quote.quote).toBe("/file:1\n-a");
  askAgentAbout(pr, "/file", lines);
  expect(agent.open.mock.calls[1][0].quote.quote).toBe("/file:1-2\n-a\n+x\n b");
});

it("contains plain keys while preserving modified shortcuts in the dock", () => {
  const parent = vi.fn();
  const tree = () => <div onKeyDown={parent}><ReviewAgentPanel /></div>;
  const view = render(tree());
  expect(screen.queryByRole("textbox")).toBeNull();
  agent.shown = true;
  view.rerender(tree());
  for (const keys of [{}, { ctrlKey: true }, { metaKey: true }, { altKey: true }])
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "j", ...keys });
  expect(parent).toHaveBeenCalledTimes(3);
  view.unmount();
  expect(agent.release).toHaveBeenCalledOnce();
});

const a = {}, b = {};
function Rows({ lines = a, count = 1000, jump = "a", layout = "split", comments = false, writingAt = -1, cursor = 800, measured = false }) {
  const pane = useRef<HTMLDivElement>(null);
  const { rootRef, slice, kept, virtual } = useDiffWindow(pane, lines, count, layout, jump, () => cursor, Number, comments);
  return <div ref={pane} data-testid="pane">
    <div ref={rootRef} data-testid="rows" data-start={slice.start} data-end={slice.end} data-kept={kept.join()} data-virtual={virtual}>
      <div key={measured ? slice.start : 0} data-window-row={measured ? slice.start : ""} />
      {writingAt >= 0 ? <div data-row-key={writingAt}><textarea /></div> : null}
    </div>
  </div>;
}

it.each([true, false])("tracks scrolling, cached measurements and the last row with ResizeObserver=%s", enabled => {
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", enabled ? class { observe() {} disconnect = disconnect } : undefined);
  let top = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top : 0, 100, enabled ? ROW : 0);
  });
  const view = render(<Rows />);
  const pane = screen.getByTestId("pane");
  const rows = screen.getByTestId("rows");
  Object.defineProperties(pane, { clientHeight: { value: 20 * ROW }, scrollHeight: { value: 1000 * ROW } });
  function scroll(y: number) {
    pane.scrollTop = top = y;
    fireEvent.scroll(pane);
  }
  scroll(100);
  expect(rows.dataset.start).toBe("0");
  scroll(500 * ROW);
  expect(rows.dataset.start).toBe(String(500 - OVERSCAN_ROWS));
  scroll(500 * ROW + 1);
  expect(rows.dataset.start).toBe(String(500 - OVERSCAN_ROWS));
  scroll(980 * ROW);
  expect(rows.dataset.end).toBe("1000");
  expect(pane.scrollTop).toBe(1000 * ROW);
  scroll(980 * ROW);
  scroll(0);
  expect(rows.dataset.start).toBe("0");
  view.rerender(<Rows lines={b} jump="passive" />);
  view.rerender(<Rows jump="return" />);
  expect(rows.dataset.start).toBe("0");
  view.rerender(<Rows count={900} />);
  view.rerender(<Rows layout="unified" />);
  view.rerender(<Rows count={50} />);
  expect(rows.dataset.virtual).toBe("false");
  if (enabled) expect(disconnect).toHaveBeenCalled();
});

it("keeps the drawn rows while a held arrow key moves the cursor within them", () => {
  let top = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top : 0, 100, ROW);
  });
  const lines = {};
  const view = render(<Rows lines={lines} jump="800:0" />);
  const pane = screen.getByTestId("pane");
  const rows = screen.getByTestId("rows");
  Object.defineProperties(pane, { clientHeight: { value: 20 * ROW }, scrollHeight: { value: 1000 * ROW } });
  pane.scrollTop = top = 790 * ROW;
  fireEvent.scroll(pane);
  const drawn = [rows.dataset.start, rows.dataset.end];
  for (let step = 1; step <= 10; step += 1) {
    pane.scrollTop = top = (790 + step) * ROW;
    view.rerender(<Rows lines={lines} jump={`800:${step}`} />);
    expect([rows.dataset.start, rows.dataset.end]).toEqual(drawn);
  }
});

it("draws few new rows, and keeps those drawn already while they are not far away", () => {
  let top = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top : 0, 100, ROW);
  });
  const lines = {};
  const view = render(<Rows lines={lines} />);
  const pane = screen.getByTestId("pane");
  const rows = screen.getByTestId("rows");
  Object.defineProperties(pane, { clientHeight: { value: 20 * ROW }, scrollHeight: { value: 1000 * ROW } });
  const scroll = (row: number) => { pane.scrollTop = top = row * ROW; fireEvent.scroll(pane); };
  const drawn = () => [Number(rows.dataset.start), Number(rows.dataset.end)];
  scroll(400);
  const [first] = drawn();
  expect(first).toBe(400 - OVERSCAN_ROWS);
  // A selection, the focus or an opened comment in row 400 is still there after a long way.
  for (const row of [430, 460, 490]) {
    scroll(row);
    expect(drawn()[0]).toBe(Math.max(first, row - MAX_OVERSCAN_ROWS));
    expect(drawn()[1]).toBeLessThanOrEqual(row + 21 + OVERSCAN_ROWS);
  }
  scroll(540);
  expect(drawn()[0]).toBe(540 - MAX_OVERSCAN_ROWS);
  // The rows of another place or file are not kept.
  scroll(800);
  expect(drawn()[0]).toBe(800 - OVERSCAN_ROWS);
  view.rerender(<Rows lines={{}} cursor={-1} jump="other" />);
  expect(drawn()[1] - drawn()[0]).toBeLessThanOrEqual(21 + 2 * OVERSCAN_ROWS);
});

it("keeps the rows in view when the file is laid out anew, or when its last comment box closes", () => {
  let top = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top : 0, 100, ROW);
  });
  const lines = {};
  const view = render(<Rows lines={lines} cursor={-1} />);
  const pane = screen.getByTestId("pane");
  const rows = screen.getByTestId("rows");
  Object.defineProperties(pane, { clientHeight: { value: 40 * ROW }, scrollHeight: { value: 1000 * ROW } });
  const scroll = (row: number) => { pane.scrollTop = top = row * ROW; fireEvent.scroll(pane); };
  const inView = (row: number) => Number(rows.dataset.start) <= row && Number(rows.dataset.end) >= row + 40;
  for (const row of [420, 450, 480, 500]) scroll(row);
  scroll(436); // Within the rows kept, so the view is not read again.
  const seen: boolean[] = [];
  const watch = new MutationObserver(() => {});
  watch.observe(rows, { attributes: true, attributeOldValue: true });
  view.rerender(<Rows lines={lines} cursor={-1} layout="unified" />);
  for (const { attributeName, oldValue } of watch.takeRecords()) if (attributeName === "data-start") seen.push(Number(oldValue) <= 436);
  expect(seen).not.toContain(false);
  expect(inView(436)).toBe(true);

  const short = {};
  scroll(0);
  view.rerender(<Rows lines={short} count={350} cursor={-1} comments />);
  scroll(200);
  expect(rows.dataset.end).toBe("350");
  view.rerender(<Rows lines={short} count={350} cursor={-1} />);
  expect(inView(200)).toBe(true);
});

it.each([20, 44, 78, 119])("fills the rows up between frames in a pane of %i rows, before the cursor needs them", (inView) => {
  const height = inView * ROW;
  const win = computeRowWindow(5000, 1000 * ROW, height, null);
  const overscan = overscanRows(height);
  expect(win.start).toBe(1000 - overscan);
  // The cursor on the last line in view when the refill is due.
  const last = win.end - refillRows(height);
  expect(holdsRow(win, last, 5000, height)).toBe(true);
  expect(overscan).toBeLessThanOrEqual(MAX_OVERSCAN_ROWS);
});

it("draws the line jumped to in a file that was not the live one before", () => {
  // The review scrolls to the line once it is drawn.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, Number(this.dataset.end) > 800 ? -790 * ROW : 0, 100, ROW);
  });
  const lines = {};
  const view = render(<Rows lines={lines} jump="passive" cursor={-1} />);
  view.rerender(<Rows lines={lines} jump="5:0" cursor={5} />);
  view.rerender(<Rows lines={lines} jump="800:1" />);
  expect(Number(screen.getByTestId("rows").dataset.end)).toBeGreaterThan(800);
});

it("keeps the rows on screen when scrolling makes the file the live one", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 100, ROW));
  const lines = {};
  const seen: string[] = [];
  const locate = vi.fn(() => 800);
  function Live({ jump }: { jump: string }) {
    const pane = useRef<HTMLDivElement>(null);
    const { rootRef, slice } = useDiffWindow(pane, lines, 1000, "split", jump, locate, Number);
    seen.push(`${jump} ${slice.start}`);
    return <div ref={pane}><div ref={rootRef} /></div>;
  }
  const view = render(<Live jump="passive" />);
  seen.length = 0;
  view.rerender(<Live jump="800:0" />);
  view.rerender(<Live jump="800:0" />);
  expect(new Set(seen)).toEqual(new Set(["800:0 0"]));
  // Leaving the file and coming back by scrolling is no jump either; a move of the cursor is.
  view.rerender(<Live jump="passive" />);
  view.rerender(<Live jump="800:0" />);
  expect(new Set(seen)).toEqual(new Set(["800:0 0", "passive 0"]));
  view.rerender(<Live jump="800:1" />);
  expect(seen.some((entry) => entry.startsWith("800:1 ") && !entry.endsWith(" 0"))).toBe(true);
});

it("keeps the drawn rows while the cursor moves within rows taller than estimated", () => {
  let top = 0;
  let tall = ROW;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top : 0, 100, tall);
  });
  const lines = {};
  const view = render(<Rows lines={lines} jump="800:0" measured />);
  const pane = screen.getByTestId("pane");
  const rows = screen.getByTestId("rows");
  Object.defineProperties(pane, { clientHeight: { value: 20 * ROW }, scrollHeight: { value: 1000 * ROW } });
  tall = 6 * ROW;
  pane.scrollTop = top = 790 * ROW;
  fireEvent.scroll(pane);
  const drawn = [rows.dataset.start, rows.dataset.end];
  view.rerender(<Rows lines={lines} jump="800:1" measured />);
  view.rerender(<Rows lines={lines} jump="800:2" measured />);
  expect([rows.dataset.start, rows.dataset.end]).toEqual(drawn);
});

it("follows the view while every row is drawn, for when that ends", () => {
  let top = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top : 0, 100, ROW);
  });
  const lines = {};
  const view = render(<Rows lines={lines} count={300} jump="1:0" cursor={1} comments />);
  const pane = screen.getByTestId("pane");
  Object.defineProperties(pane, { clientHeight: { value: 50 * ROW }, scrollHeight: { value: 300 * ROW } });
  pane.scrollTop = top = 115 * ROW;
  view.rerender(<Rows lines={lines} count={300} jump="120:1" cursor={120} comments />);
  view.rerender(<Rows lines={lines} count={300} jump="120:1" cursor={120} />);
  expect(Number(screen.getByTestId("rows").dataset.end)).toBeGreaterThanOrEqual(165);
});

it("draws every row of a mid-sized file while it has comments or selected code", () => {
  const view = render(<Rows lines={{}} count={300} />);
  const rows = screen.getByTestId("rows");
  expect(Number(rows.dataset.end) - Number(rows.dataset.start)).toBeLessThan(300);
  view.rerender(<Rows lines={a} count={300} comments />);
  expect([rows.dataset.start, rows.dataset.end]).toEqual(["0", "300"]);
  view.rerender(<Rows lines={a} count={300} />);
  expect(Number(rows.dataset.end) - Number(rows.dataset.start)).toBeLessThan(300);
  vi.spyOn(window, "getSelection").mockReturnValue({ isCollapsed: false, containsNode: () => true } as unknown as Selection);
  view.rerender(<Rows lines={b} count={300} />);
  expect([rows.dataset.start, rows.dataset.end]).toEqual(["0", "300"]);
});

it("keeps a row somebody is writing in while it is outside the window", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -500 * ROW : 0, 100, ROW);
  });
  const view = render(<Rows lines={{}} />);
  view.rerender(<Rows lines={a} writingAt={20} />);
  const rows = screen.getByTestId("rows");
  fireEvent.scroll(screen.getByTestId("pane"));
  view.rerender(<Rows lines={a} writingAt={20} />);
  expect(Number(rows.dataset.start)).toBeGreaterThan(20);
  expect(rows.dataset.kept).toBe("20");
  view.rerender(<Rows lines={a} />);
  view.rerender(<Rows lines={a} jump="b" />);
  expect(rows.dataset.kept).toBe("");
});

it("keeps the rows in view drawn when the cursor jumps to a place close by", () => {
  const before = computeRowWindow(5000, 500 * ROW, 40 * ROW, null);
  const after = computeRowWindow(5000, 500 * ROW, 40 * ROW, 590, undefined, ROW, before);
  expect(after.start).toBeLessThanOrEqual(505);
  expect(holdsRow(after, 590, 5000, 40 * ROW)).toBe(true);
});

it("keeps a visible cursor in place and pins one above the viewport", () => {
  expect(computeRowWindow(1000, 500 * ROW, 20 * ROW, 500).start).toBe(500 - OVERSCAN_ROWS);
  expect(computeRowWindow(1000, 500 * ROW, 20 * ROW, 10).start).toBe(0);
  // Just inside the window counts as outside: the rows above it are not drawn yet.
  expect(computeRowWindow(1000, 500 * ROW, 20 * ROW, 503 - OVERSCAN_ROWS).start).toBe(493 - 2 * OVERSCAN_ROWS);
});

it("replaces estimates when a wrapped row shrinks back to one line", () => {
  const heights = new RowHeights(501);
  heights.measure(4, [ROW, 3 * ROW, ROW]);
  expect(heights.rowAt(8 * ROW - 1)).toBe(5);
  heights.measure(5, [ROW]);
  expect(heights.top(6)).toBe(6 * ROW);
});

it("counts heights and places in the pixels of a style while the app is zoomed", () => {
  const zoom = 1.25;
  Object.defineProperty(Element.prototype, "currentCSSZoom", { value: zoom, configurable: true });
  let top = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top * zoom : 0, 100, ROW * zoom);
  });
  try {
    render(<Rows lines={{}} />);
    const pane = screen.getByTestId("pane");
    Object.defineProperties(pane, { clientHeight: { value: 20 * ROW }, scrollHeight: { value: 1000 * ROW } });
    pane.scrollTop = top = 500 * ROW;
    fireEvent.scroll(pane);
    expect(screen.getByTestId("rows").dataset.start).toBe(String(500 - OVERSCAN_ROWS));
  } finally {
    Reflect.deleteProperty(Element.prototype, "currentCSSZoom");
  }
});

it("makes up only for this file's rows when the page moved while rows were being drawn", () => {
  let top = 0;
  let shift = 0;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return new DOMRect(0, this.dataset.testid === "rows" ? -top : this.dataset.windowRow != null ? shift : 0, 100, ROW);
  });
  render(<Rows lines={{}} />);
  const pane = screen.getByTestId("pane");
  Object.defineProperties(pane, { clientHeight: { value: 20 * ROW }, scrollHeight: { value: 1000 * ROW } });
  const scroll = (row: number) => { pane.scrollTop = top = row * ROW; fireEvent.scroll(pane); };
  scroll(500);
  later.hold = true;
  try {
    // Near the edge of the drawn rows, but not so near that they are drawn at once.
    const step = OVERSCAN_ROWS - (REFILL_ROWS + URGENT_ROWS) / 2;
    scroll(500 + step);
    expect(later.run).toHaveLength(1);
    // A file above grew by 100 and the page was scrolled along with it.
    pane.scrollTop += 100;
    act(() => later.run.splice(0).forEach((draw) => draw()));
    expect(pane.scrollTop).toBe((500 + step) * ROW + 100);

    // The rows drawn above the line are 30 taller than estimated.
    scroll(500 + 2 * step);
    expect(later.run).toHaveLength(1);
    shift = 30;
    act(() => later.run.splice(0).forEach((draw) => draw()));
    expect(pane.scrollTop).toBe((500 + 2 * step) * ROW + 30);
  } finally {
    later.hold = false;
    later.run.length = 0;
  }
});
