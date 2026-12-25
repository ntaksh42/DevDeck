import { act, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { clampDiffZoom, DEFAULT_DIFF_ZOOM, MAX_DIFF_ZOOM, MIN_DIFF_ZOOM } from "./reviewPrefs";
import { stepDiffZoom, useDiffWheelZoom, useDiffZoom, WHEEL_ZOOM_THRESHOLD } from "./useDiffZoom";

function wheelEvent(init: WheelEventInit) {
  return new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
}

describe("diff zoom math", () => {
  it("clamps zoom values and rejects non-finite input", () => {
    expect(clampDiffZoom(1.234)).toBe(1.23);
    expect(clampDiffZoom(0.1)).toBe(MIN_DIFF_ZOOM);
    expect(clampDiffZoom(5)).toBe(MAX_DIFF_ZOOM);
    expect(clampDiffZoom(Number.NaN)).toBe(DEFAULT_DIFF_ZOOM);
    expect(clampDiffZoom(Number.POSITIVE_INFINITY)).toBe(DEFAULT_DIFF_ZOOM);
  });

  it("steps zoom in 10% increments without floating-point drift", () => {
    expect(stepDiffZoom(1, 1)).toBe(1.1);
    expect(stepDiffZoom(1.1, 1)).toBe(1.2);
    expect(stepDiffZoom(1.2, 1)).toBe(1.3);
    expect(stepDiffZoom(1, -1)).toBe(0.9);
    expect(stepDiffZoom(MIN_DIFF_ZOOM, -1)).toBe(MIN_DIFF_ZOOM);
    expect(stepDiffZoom(MAX_DIFF_ZOOM, 1)).toBe(MAX_DIFF_ZOOM);
  });
});

describe("useDiffWheelZoom", () => {
  it("ignores plain wheel and Ctrl+Alt+wheel events", () => {
    const el = document.createElement("div");
    const ref = createRef<HTMLDivElement>();
    ref.current = el;
    const onStep = vi.fn();
    renderHook(() => useDiffWheelZoom(ref, onStep));

    const plain = wheelEvent({ deltaY: -100 });
    el.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);

    const withAlt = wheelEvent({ deltaY: -100, ctrlKey: true, altKey: true });
    el.dispatchEvent(withAlt);
    expect(withAlt.defaultPrevented).toBe(false);
    expect(onStep).not.toHaveBeenCalled();
  });

  it("zooms on Ctrl/Meta + mouse wheel and stops propagation", () => {
    const el = document.createElement("div");
    const ref = createRef<HTMLDivElement>();
    ref.current = el;
    const onStep = vi.fn();
    const parent = document.createElement("div");
    parent.appendChild(el);
    const parentSpy = vi.fn();
    parent.addEventListener("wheel", parentSpy);

    renderHook(() => useDiffWheelZoom(ref, onStep));

    const up = wheelEvent({ deltaY: -100, ctrlKey: true });
    el.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    expect(parentSpy).not.toHaveBeenCalled();
    expect(onStep).toHaveBeenLastCalledWith(1);

    const down = wheelEvent({ deltaY: 120, metaKey: true });
    el.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(onStep).toHaveBeenLastCalledWith(-1);

    const lineMode = wheelEvent({ deltaY: -3, deltaMode: 1, ctrlKey: true });
    el.dispatchEvent(lineMode);
    expect(onStep).toHaveBeenLastCalledWith(1);

    const zero = wheelEvent({ deltaY: 0, ctrlKey: true });
    el.dispatchEvent(zero);
    expect(zero.defaultPrevented).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(3);
  });

  it("accumulates fine trackpad deltas and resets when direction reverses", () => {
    const el = document.createElement("div");
    const ref = createRef<HTMLDivElement>();
    ref.current = el;
    const onStep = vi.fn();
    renderHook(() => useDiffWheelZoom(ref, onStep));

    el.dispatchEvent(wheelEvent({ deltaY: -20, ctrlKey: true }));
    el.dispatchEvent(wheelEvent({ deltaY: -20, ctrlKey: true }));
    expect(onStep).not.toHaveBeenCalled();

    // Reversing direction clears the previous partial delta instead of subtracting from it.
    el.dispatchEvent(wheelEvent({ deltaY: 20, ctrlKey: true }));
    expect(onStep).not.toHaveBeenCalled();

    el.dispatchEvent(wheelEvent({ deltaY: WHEEL_ZOOM_THRESHOLD - 15, ctrlKey: true }));
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onStep).toHaveBeenLastCalledWith(-1);
  });
});

describe("useDiffZoom keyboard handling", () => {
  it("handles Ctrl/Cmd +, -, and 0 and stops propagation so global UI scale stays untouched", () => {
    const ref = createRef<HTMLDivElement>();
    let value = 1;
    const savePref = vi.fn((_key, next) => {
      value = typeof next === "function" ? next(value) : next;
    });
    const { result } = renderHook(() => useDiffZoom(ref, value, savePref));

    const makeKey = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
      key,
      ctrlKey: mods.ctrlKey ?? true,
      metaKey: mods.metaKey ?? false,
      altKey: mods.altKey ?? false,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });

    const zoomIn = makeKey("=");
    act(() => {
      expect(result.current.handleKeyDown(zoomIn as never)).toBe(true);
    });
    expect(value).toBe(1.1);
    expect(zoomIn.preventDefault).toHaveBeenCalled();
    expect(zoomIn.stopPropagation).toHaveBeenCalled();

    const zoomOut = makeKey("-");
    act(() => {
      expect(result.current.handleKeyDown(zoomOut as never)).toBe(true);
    });
    expect(value).toBe(1);

    const zoomPlus = makeKey("+");
    act(() => {
      expect(result.current.handleKeyDown(zoomPlus as never)).toBe(true);
    });
    expect(value).toBe(1.1);

    const reset = makeKey("0", { ctrlKey: false, metaKey: true });
    act(() => {
      expect(result.current.handleKeyDown(reset as never)).toBe(true);
    });
    expect(value).toBe(1);

    const alt = makeKey("=", { altKey: true });
    expect(result.current.handleKeyDown(alt as never)).toBe(false);
    expect(alt.preventDefault).not.toHaveBeenCalled();
  });
});
