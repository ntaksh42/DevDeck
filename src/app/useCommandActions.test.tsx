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
      workItemViewsEnabled: true, workItemViews: [], openWorkItemView: noop,
    }),
  );
  const shortcut = (id: string) => result.current.find((action) => action.id === id)?.shortcut;
  expect(shortcut("general.sync")).toBe("Ctrl+Shift+E");
  expect(shortcut("nav.settings")).toBe("Alt+S");
  expect(shortcut("general.shortcuts")).toBe("F1");
  expect(shortcut("focus.grid")).toBe("Ctrl+G");
});

it("offers saved Work Item Views, the unpinned ones only once something is typed", () => {
  const noop = vi.fn();
  const openWorkItemView = vi.fn();
  const view = { projectId: "", wiql: "" };
  const { result } = renderHook(() =>
    useCommandActions({
      activeView: "myReviews", organizationsLength: 1, syncPending: false, readOnlyMode: false,
      quickPipelines: [], setView: noop, syncAll: noop, refreshCurrentView: noop,
      runQuickPipeline: noop, openHelp: noop, openWorkItemView,
      workItemViewsEnabled: true,
      workItemViews: [{ ...view, id: "a", name: "Assigned", pinned: true }, { ...view, id: "b", name: "Bugs" }],
    }),
  );
  const [pinned, other] = result.current;
  expect([pinned.label, pinned.typedOnly, other.label, other.typedOnly]).toEqual(["Assigned", false, "Bugs", true]);
  other.run();
  expect(openWorkItemView).toHaveBeenCalledWith("b");
});
