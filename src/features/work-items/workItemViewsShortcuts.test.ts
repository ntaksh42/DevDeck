import { describe, expect, it, afterEach } from "vitest";
import {
  hasBlockingViewSwitchOverlay,
  parseViewSwitchShortcut,
  resolveViewSwitchIndex,
} from "./workItemViewsShortcuts";

function makeEvent(
  overrides: Partial<Parameters<typeof parseViewSwitchShortcut>[0]> = {},
): Parameters<typeof parseViewSwitchShortcut>[0] {
  return {
    key: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    target: document.body,
    ...overrides,
  };
}

describe("workItemViewsShortcuts", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  describe("parseViewSwitchShortcut", () => {
    it("parses [ and ] for previous and next view", () => {
      expect(parseViewSwitchShortcut(makeEvent({ key: "[" }))).toEqual({ type: "step", delta: -1 });
      expect(parseViewSwitchShortcut(makeEvent({ key: "]" }))).toEqual({ type: "step", delta: 1 });
      // Some keyboard layouts require Shift for brackets.
      expect(parseViewSwitchShortcut(makeEvent({ key: "]", shiftKey: true }))).toEqual({
        type: "step",
        delta: 1,
      });
    });

    it("parses Ctrl/Meta + PageUp / PageDown", () => {
      expect(parseViewSwitchShortcut(makeEvent({ key: "PageUp", ctrlKey: true }))).toEqual({
        type: "step",
        delta: -1,
      });
      expect(parseViewSwitchShortcut(makeEvent({ key: "PageDown", ctrlKey: true }))).toEqual({
        type: "step",
        delta: 1,
      });
      expect(parseViewSwitchShortcut(makeEvent({ key: "PageUp", metaKey: true }))).toEqual({
        type: "step",
        delta: -1,
      });
      expect(parseViewSwitchShortcut(makeEvent({ key: "PageDown", metaKey: true }))).toEqual({
        type: "step",
        delta: 1,
      });
    });

    it("parses Ctrl/Meta + 1..9 for direct view jumps", () => {
      expect(parseViewSwitchShortcut(makeEvent({ key: "1", ctrlKey: true }))).toEqual({
        type: "index",
        index: 0,
      });
      expect(parseViewSwitchShortcut(makeEvent({ key: "9", ctrlKey: true }))).toEqual({
        type: "index",
        index: 8,
      });
      expect(parseViewSwitchShortcut(makeEvent({ key: "3", metaKey: true }))).toEqual({
        type: "index",
        index: 2,
      });
    });

    it("ignores non-matching, modified, prevented, composing, and editable events", () => {
      // Plain digits belong to preview field presets; Ctrl+0 resets zoom.
      expect(parseViewSwitchShortcut(makeEvent({ key: "1" }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "0", ctrlKey: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "1", altKey: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "1", ctrlKey: true, shiftKey: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "PageDown" }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "PageDown", ctrlKey: true, altKey: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "]", ctrlKey: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "]", altKey: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "]", defaultPrevented: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "]", isComposing: true }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "Process" }))).toBeNull();

      const input = document.createElement("input");
      document.body.appendChild(input);
      expect(parseViewSwitchShortcut(makeEvent({ key: "]", target: input }))).toBeNull();
      expect(parseViewSwitchShortcut(makeEvent({ key: "2", ctrlKey: true, target: input }))).toBeNull();
    });
  });

  describe("resolveViewSwitchIndex", () => {
    it("wraps around when stepping across views", () => {
      expect(resolveViewSwitchIndex({ type: "step", delta: 1 }, 0, 3)).toBe(1);
      expect(resolveViewSwitchIndex({ type: "step", delta: 1 }, 2, 3)).toBe(0);
      expect(resolveViewSwitchIndex({ type: "step", delta: -1 }, 0, 3)).toBe(2);
      expect(resolveViewSwitchIndex({ type: "step", delta: -1 }, 2, 3)).toBe(1);
    });

    it("returns null when stepping with fewer than 2 views", () => {
      expect(resolveViewSwitchIndex({ type: "step", delta: 1 }, 0, 0)).toBeNull();
      expect(resolveViewSwitchIndex({ type: "step", delta: 1 }, 0, 1)).toBeNull();
    });

    it("resolves direct numeric jumps and rejects out-of-range indices", () => {
      expect(resolveViewSwitchIndex({ type: "index", index: 0 }, 2, 3)).toBe(0);
      expect(resolveViewSwitchIndex({ type: "index", index: 2 }, 0, 3)).toBe(2);
      expect(resolveViewSwitchIndex({ type: "index", index: 3 }, 0, 3)).toBeNull();
      expect(resolveViewSwitchIndex({ type: "index", index: -1 }, 0, 3)).toBeNull();
    });
  });

  describe("hasBlockingViewSwitchOverlay", () => {
    it("ignores non-overlay elements and hidden overlays including hidden ancestors", () => {
      document.body.innerHTML = `
        <div role="listbox"></div>
        <div role="dialog" hidden></div>
        <div hidden><div role="menu"></div></div>
        <div style="display: none"><div data-view-switch-overlay="true"></div></div>
        <div role="menu" style="display: none"></div>
        <div aria-hidden="true"><div aria-modal="true"></div></div>
      `;
      expect(hasBlockingViewSwitchOverlay()).toBe(false);
    });

    it("detects visible dialogs, menus, and marked popovers", () => {
      document.body.innerHTML = `<div role="menu"></div>`;
      expect(hasBlockingViewSwitchOverlay()).toBe(true);

      document.body.innerHTML = `<div role="dialog" aria-modal="true"></div>`;
      expect(hasBlockingViewSwitchOverlay()).toBe(true);

      document.body.innerHTML = `<div data-view-switch-overlay="true"></div>`;
      expect(hasBlockingViewSwitchOverlay()).toBe(true);
    });
  });
});
