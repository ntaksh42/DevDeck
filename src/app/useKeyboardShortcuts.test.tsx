import { fireEvent, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { defaultKeybindingMap } from "@/lib/keybindings";
import { loadUiScale, resetUiScale } from "@/lib/uiScale";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";

function sharedProps() {
  return {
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
}

it("uses the current sidebar actions after the window became narrow", () => {
  const shared = sharedProps();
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

it("zooms the app with the + key of a Japanese layout, unless Ctrl+; is customized", () => {
  resetUiScale();
  const sidebar = { setSidebarCollapsed: vi.fn(), focusNavigation: vi.fn() };
  const props = { ...sharedProps(), ...sidebar };
  const { rerender } = renderHook((p: typeof props) => useKeyboardShortcuts(p), { initialProps: props });

  fireEvent.keyDown(window, { key: ";", keyCode: 186, ctrlKey: true });
  expect(loadUiScale()).toBe(100);
  fireEvent.keyDown(window, { key: ";", keyCode: 187, ctrlKey: true });
  expect(loadUiScale()).toBe(110);

  rerender({ ...props, keybindings: { ...props.keybindings, uiScaleReset: "Ctrl+;" } });
  fireEvent.keyDown(window, { key: ";", keyCode: 187, ctrlKey: true });
  expect(loadUiScale()).toBe(100);
});

it("only navigates to the cross-org summary when enabled", () => {
  const props = { ...sharedProps(), setSidebarCollapsed: vi.fn(), focusNavigation: vi.fn() };
  const { rerender } = renderHook((enabled) => useKeyboardShortcuts({ ...props, crossOrgSummaryEnabled: enabled }), {
    initialProps: false,
  });
  const go = () => {
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "o" });
  };
  go();
  expect(props.setView).not.toHaveBeenCalled();
  rerender(true);
  go();
  expect(props.setView).toHaveBeenCalledWith("crossOrgSummary");
});

it("moves neither the focus nor the view behind a modal dialog", () => {
  const props = { ...sharedProps(), setSidebarCollapsed: vi.fn(), focusNavigation: vi.fn() };
  renderHook(() => useKeyboardShortcuts(props));
  const dialog = document.body.appendChild(document.createElement("div"));
  dialog.setAttribute("aria-modal", "true");
  try {
    fireEvent.keyDown(dialog, { key: "n", ctrlKey: true });
    expect(props.focusNavigation).not.toHaveBeenCalled();
    // Still kept from the browser: its history, the print dialog and the find bar.
    expect(fireEvent.keyDown(dialog, { key: "ArrowLeft", altKey: true })).toBe(false);
    expect(fireEvent.keyDown(dialog, { key: "p", ctrlKey: true })).toBe(false);
    expect(fireEvent.keyDown(dialog, { key: "f", ctrlKey: true })).toBe(false);
    expect(props.navigateHistory).not.toHaveBeenCalled();
  } finally {
    dialog.remove();
  }
});
