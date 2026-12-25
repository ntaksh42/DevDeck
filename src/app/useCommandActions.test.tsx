import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { saveKeybindingOverrides } from "@/lib/keybindings";
import { useCommandActions } from "./useCommandActions";

afterEach(() => localStorage.clear());

it("shows the shortcuts the user bound, not the defaults", () => {
  saveKeybindingOverrides({ syncNow: "Ctrl+Shift+E", openSettings: "Alt+S", help: "F1" });
  const noop = vi.fn();
  const { result } = renderHook(() =>
    useCommandActions({
      activeView: "myReviews", organizationsLength: 1, syncPending: false, readOnlyMode: false,
      quickPipelines: [], setView: noop, syncAll: noop, refreshCurrentView: noop,
      runQuickPipeline: noop, openHelp: noop,
    }),
  );
  const shortcut = (id: string) => result.current.find((action) => action.id === id)?.shortcut;
  expect(shortcut("general.sync")).toBe("Ctrl+Shift+E");
  expect(shortcut("nav.settings")).toBe("Alt+S");
  expect(shortcut("general.shortcuts")).toBe("F1");
  expect(shortcut("focus.grid")).toBe("Ctrl+G");
});
