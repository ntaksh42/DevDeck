import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OPEN_HELP_EVENT } from "@/lib/helpEvents";
import { nextChangeTarget, nextChange, nextThreadTarget, nextUnviewedFile, usePrDiffKeyboard, type PrDiffKeyboardOptions } from "./usePrDiffKeyboard";
import { reviewTools, toolForKey } from "./reviewTools";

const files = ["a", "b", "c"].map(path => ({ path, changeType: "edit", originalPath: null }));

function setup(patch: Partial<PrDiffKeyboardOptions> = {}) {
  const actions = {
    selectFile: vi.fn(), toggleViewed: vi.fn(), moveCursor: vi.fn(), openComposer: vi.fn(),
    openInBrowser: vi.fn(), toggleWhitespace: vi.fn(), toggleFullFile: vi.fn(), toggleSplit: vi.fn(),
    toggleFileList: vi.fn(), moveThread: vi.fn(), focusFilter: vi.fn(), openQuickOpen: vi.fn(), close: vi.fn(),
  };
  const options = {
    ...actions, files, selectedFile: files[1], isViewed: () => false, cursor: 2, lineCount: 5, starts: [0, 4], ...patch,
  };
  const outer = vi.fn();
  function Review() {
    return <div onKeyDown={outer}><div role="dialog" onKeyDown={usePrDiffKeyboard(options)}>
      <input /><button>action</button>
    </div></div>;
  }
  render(<Review />);
  const dialog = screen.getByRole("dialog");
  const key = (key: string, modifiers = {}, target = dialog) => fireEvent.keyDown(target, { key, ...modifiers });
  return { ...actions, key, outer };
}

it("routes commands within the review and preserves native activation of controls", () => {
  const help = vi.fn();
  window.addEventListener(OPEN_HELP_EVENT, help, { once: true });
  const a = setup();
  for (const key of ["j", "J", "k", "K", "v", "V", "c", "C", "d", "D", "o", "O", "w", "W", "f", "F", "/", "F1", "Escape"]) {
    expect(a.key(key, {})).toBe(false);
  }
  expect(a.selectFile.mock.calls.flat()).toEqual([files[2], files[2], files[0], files[0]]);
  for (const fn of [a.toggleViewed, a.openComposer, a.toggleSplit, a.openInBrowser, a.toggleWhitespace, a.toggleFullFile]) {
    expect(fn).toHaveBeenCalledTimes(2);
  }
  expect(help.mock.calls[0][0].detail.section).toBe("file-review");
  expect(a.focusFilter).toHaveBeenCalledOnce();
  expect(a.close).toHaveBeenCalledOnce();
  expect(a.toggleFileList).not.toHaveBeenCalled();
  expect(a.key("Enter", {}, screen.getByRole("button"))).toBe(true);
  expect(a.key("ArrowRight")).toBe(true);
  expect(a.key("x")).toBe(true);
  expect(a.outer).not.toHaveBeenCalled();
});

it("respects IME, editable targets, modifier chords and auto-repeat", () => {
  const a = setup();
  const input = screen.getByRole("textbox");
  for (const key of ["j", "v", "s", "c"]) expect(a.key(key, {}, input)).toBe(true);
  expect(a.key("Escape", { isComposing: true })).toBe(true);
  expect(a.close).not.toHaveBeenCalled();
  for (const modifiers of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }, { ctrlKey: true, altKey: true }]) {
    expect(a.key("j", modifiers)).toBe(true);
  }
  expect(a.selectFile).not.toHaveBeenCalled();
  for (const shiftKey of [false, true]) expect(a.key("f", { shiftKey, ctrlKey: true })).toBe(true);
  for (const extra of [{ metaKey: true }, { altKey: true }, { shiftKey: true }]) {
    expect(a.key("b", { ctrlKey: true, ...extra })).toBe(true);
  }
  expect(a.key("b", { ctrlKey: true }, input)).toBe(true);
  for (const repeat of [false, true]) expect(a.key("b", { ctrlKey: true, repeat })).toBe(false);
  expect(a.toggleFileList).toHaveBeenCalledOnce();
  expect(a.key("p", { metaKey: true })).toBe(false);
  expect(a.key("m", { ctrlKey: true }, input)).toBe(false);
  expect(a.openQuickOpen.mock.calls).toEqual([[""], [">"]]);
});

it("maps Alt shortcuts to the wider actions, leaves Shift + a letter alone and forwards caret, side and direction", () => {
  const callbacks = {
    markViewedAndNext: vi.fn(), extendSelection: vi.fn(), copyLink: vi.fn(), openFileComposer: vi.fn(),
    replyToThread: vi.fn(), toggleResolveThread: vi.fn(), expandGapNearCursor: vi.fn(), collapseGaps: vi.fn(),
    openSearch: vi.fn(), openGlobalSearch: vi.fn(), setSide: vi.fn(), moveCaret: vi.fn(), moveCaretEdge: vi.fn(),
    copySelection: vi.fn(() => true), stepLine: vi.fn(), moveChange: vi.fn(), submitReview: vi.fn(),
    toggleClosedAtCursor: vi.fn(), toolKey: vi.fn(() => true),
  };
  const a = setup(callbacks);
  for (const key of ["V", "R", "E", "N", "P", "C", "L", "S"]) expect(a.key(key, { shiftKey: true })).toBe(true);
  for (const fn of [...Object.values(callbacks), a.moveThread, a.toggleViewed]) expect(fn).not.toHaveBeenCalled();
  for (const key of ["v", "r", "e", "n", "p", "c", "l", "s"]) expect(a.key(key, { altKey: true })).toBe(false);
  for (const key of ["v", "c", "s"]) expect(a.key(key, { altKey: true }, screen.getByRole("textbox"))).toBe(true);
  for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]) expect(a.key(key, { shiftKey: true })).toBe(false);
  for (const key of ["r", "e", "n", "p", "l", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", "y"]) {
    expect(a.key(key)).toBe(false);
  }
  expect(a.key("ArrowLeft", { altKey: true })).toBe(false);
  expect(a.key("ArrowRight", { altKey: true })).toBe(false);
  expect(a.key("c", { ctrlKey: true })).toBe(false);
  a.key("f", { ctrlKey: true });
  a.key("F", { metaKey: true, shiftKey: true });
  expect(callbacks.markViewedAndNext).toHaveBeenCalledWith(files[1]);
  expect(callbacks.extendSelection.mock.calls.flat()).toEqual([-1, 1]);
  expect(callbacks.stepLine.mock.calls.flat()).toEqual([1, 3]);
  expect(callbacks.setSide.mock.calls.flat()).toEqual(["left", "right"]);
  expect(callbacks.moveCaret.mock.calls).toEqual([[-1, true], [1, true], [-1, false], [1, false]]);
  expect(callbacks.moveCaretEdge.mock.calls).toEqual([["start", true], ["end", true], ["start", false], ["end", false]]);
  expect(callbacks.copySelection).toHaveBeenCalledOnce();
  expect(callbacks.moveChange.mock.calls.flat()).toEqual([1, -1]);
  expect(a.moveThread.mock.calls.flat()).toEqual([1, -1]);
  expect(callbacks.copyLink.mock.calls.flat()).toEqual([true, false]);
  expect(callbacks.toolKey).toHaveBeenCalledWith("y", false);
  for (const fn of Object.values(callbacks)) expect(fn).toHaveBeenCalled();
});

it("uses local change navigation without cross-file handlers", () => {
  const a = setup();
  for (const key of ["n", "p", "ArrowDown", "ArrowUp"]) a.key(key);
  expect(a.moveCursor.mock.calls.flat()).toEqual([4, 0, 3, 1]);
  for (const key of ["r", "e", "l", "Enter"]) {
    a.key(key);
    a.key(key, { altKey: true });
  }
});

it("handles missing selection and absent optional actions", () => {
  const a = setup({ cursor: null, selectedFile: null, starts: [] });
  for (const key of ["n", "p", "v", "ArrowUp", "ArrowDown"]) a.key(key, { shiftKey: key.startsWith("Arrow") });
  expect(a.moveCursor.mock.calls.flat()).toEqual([0, 0]);
  expect(a.toggleViewed).not.toHaveBeenCalled();
  expect(nextChangeTarget([1], 1, -1, files, 1)).toEqual({ file: files[0], edge: "last" });
  expect(nextChange([1, 2], null, -1)).toBe(2);
  expect(nextChange([1, 2], null, 1)).toBe(1);
  expect(nextUnviewedFile(files, null, () => false)).toBe(files[0]);
  expect(nextThreadTarget([4, 2], null, -1, files, 0, () => false)).toEqual({ line: 4 });
  expect(nextThreadTarget([4, 2], null, 1, files, 0, () => false)).toEqual({ line: 2 });
  expect(nextThreadTarget([4, 2], 3, -1, files, 0, () => false)).toEqual({ line: 2 });
  expect(nextThreadTarget([], 3, -1, files, 0, () => true)).toEqual({ file: files[2], edge: "last" });
});

it("dispatches menu shortcuts and consumes unavailable commands without running them", () => {
  const setPanel = vi.fn();
  const stepCommit = vi.fn();
  const disabled = vi.fn();
  const tools = reviewTools({
    panel: null, setPanel, counts: { later: 2 }, canMark: false, markdown: false,
    counterpart: null, newPush: false, canStep: true,
    toggleLater: disabled, openHistory: disabled, openDefinition: disabled, openCallers: disabled,
    openCounterpart: disabled, askAgent: disabled, toggleRendered: disabled, showNewPush: disabled,
    toggleAllFiles: vi.fn(), toggleFoldComments: vi.fn(), toggleClosed: vi.fn(), stepCommit,
  });
  expect(toolForKey(tools, "unknown", false)).toBe(false);
  for (const key of ["x", "b", "g", "h", "i", "t", ",", "."]) expect(toolForKey(tools, key, false)).toBe(true);
  expect(toolForKey(tools, "b", true)).toBe(true);
  expect(setPanel.mock.calls.map(([panel]) => panel.kind)).toEqual(["repeated", "later"]);
  expect(stepCommit.mock.calls.flat()).toEqual([-1, 1]);
  expect(disabled).not.toHaveBeenCalled();
});

it("scrolls the diff by page keys and Ctrl+Home/End, except where a control or a text box needs them", () => {
  const pageDiff = vi.fn();
  const a = setup({ pageDiff });
  for (const [key, shiftKey, ctrlKey] of [
    ["PageDown", false, false],
    ["PageUp", false, false],
    [" ", false, false],
    [" ", true, false],
    ["Home", false, true],
    ["End", false, true],
  ] as const) {
    expect(a.key(key, { shiftKey, ctrlKey })).toBe(false);
  }
  expect(pageDiff.mock.calls.flat()).toEqual(["pageDown", "pageUp", "pageDown", "pageUp", "start", "end"]);
  for (const target of [screen.getByRole("textbox"), screen.getByRole("button")]) {
    for (const [key, ctrlKey] of [[" ", false], ["Home", true], ["End", true]] as const) {
      expect(a.key(key, { ctrlKey }, target)).toBe(true);
    }
  }
  expect(a.key("Home")).toBe(true);
  expect(a.key("End")).toBe(true);
  expect(pageDiff).toHaveBeenCalledTimes(6);
});
