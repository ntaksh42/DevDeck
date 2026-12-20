// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useNarrowSidebar } from "./useNarrowSidebar";

describe("useNarrowSidebar", () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("opens overlay drawer and auto-closes on navigate when viewport is below 1024px", () => {
    let listener: (() => void) | null = null;
    let matches = true;
    window.matchMedia = vi.fn().mockImplementation(() => ({
      get matches() { return matches; },
      addEventListener: (_: string, fn: () => void) => { listener = fn; },
      removeEventListener: vi.fn(),
    }));
    const focusNavigation = vi.fn();
    const setSidebarCollapsed = vi.fn();
    const setView = vi.fn();

    const { result } = renderHook(() =>
      useNarrowSidebar({
        sidebarRef: { current: { focusNavigation } },
        setSidebarCollapsed,
        setView,
      }),
    );

    expect(result.current.isNarrow).toBe(true);
    expect(result.current.drawerOpen).toBe(false);

    act(() => result.current.toggle());
    expect(result.current.drawerOpen).toBe(true);
    expect(setSidebarCollapsed).not.toHaveBeenCalled();

    act(() => result.current.navigate("inbox"));
    expect(setView).toHaveBeenCalledWith("inbox");
    expect(result.current.drawerOpen).toBe(false);

    act(() => result.current.toggle());
    expect(result.current.drawerOpen).toBe(true);

    // Expanding viewport back above 1024px closes the narrow drawer.
    matches = false;
    act(() => listener?.());
    expect(result.current.isNarrow).toBe(false);
    expect(result.current.drawerOpen).toBe(false);
  });
});
