import { fireEvent, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { defaultKeybindingMap } from "@/lib/keybindings";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";

it("uses the current sidebar actions after the window became narrow", () => {
  const shared = {
    activeView: "myReviews" as const,
    organizationsLength: 1,
    syncPending: false,
    syncAll: vi.fn(),
    keybindings: defaultKeybindingMap(),
    navigateHistory: vi.fn(),
    openCommandPalette: vi.fn(),
    openHelp: vi.fn(),
    closeHelp: vi.fn(),
    closeCommandPalette: vi.fn(),
    setView: vi.fn(),
    refreshCurrentView: vi.fn(),
  };
  const wide = { setSidebarCollapsed: vi.fn(), focusNavigation: vi.fn() };
  const narrow = { setSidebarCollapsed: vi.fn(), focusNavigation: vi.fn() };
  const { rerender } = renderHook((props: typeof wide) => useKeyboardShortcuts({ ...shared, ...props }), {
    initialProps: wide,
  });
  rerender(narrow);

  fireEvent.keyDown(window, { key: "\\", ctrlKey: true });
  fireEvent.keyDown(window, { key: "n", ctrlKey: true });

  expect(narrow.setSidebarCollapsed).toHaveBeenCalledTimes(1);
  expect(narrow.focusNavigation).toHaveBeenCalledTimes(1);
  expect(wide.setSidebarCollapsed).not.toHaveBeenCalled();
  expect(wide.focusNavigation).not.toHaveBeenCalled();
});
