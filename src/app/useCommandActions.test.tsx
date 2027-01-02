import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { saveKeybindingOverrides } from "@/lib/keybindings";
import { useCommandActions } from "./useCommandActions";

afterEach(() => localStorage.clear());

const noop = vi.fn();
const params = {
  organizationsLength: 1, syncPending: false, readOnlyMode: false,
  quickPipelines: [], syncAll: noop, refreshCurrentView: noop, runQuickPipeline: noop, openHelp: noop,
};

it("shows the shortcuts the user bound, not the defaults", () => {
  saveKeybindingOverrides({ syncNow: "Ctrl+Shift+E", toggleKeyHints: "Alt+H" });
  const { result } = renderHook(() => useCommandActions(params));
  const shortcut = (id: string) => result.current.find((action) => action.id === id)?.shortcut;
  expect(shortcut("general.sync")).toBe("Ctrl+Shift+E");
  expect(shortcut("general.keyHints")).toBe("Alt+H");
  expect(shortcut("general.shortcuts")).toBe("F1");
});

it("offers no navigation or focus command", () => {
  const { result } = renderHook(() => useCommandActions(params));
  expect(result.current.map((action) => action.group)).toEqual(Array(result.current.length).fill("General"));
});
