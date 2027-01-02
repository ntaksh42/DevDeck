import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";
import { matchesCombo, normalizeKey, type KeybindingMap } from "@/lib/keybindings";
import {
  isEditableTarget,
  isImeComposing,
  focusWorkItemCommentInput,
  focusPullRequestCommentInput,
  focusNextPullRequestThreadReply,
  focusFilterInput,
  selectedFindText,
  focusPrimaryGrid,
  focusPrimaryPreview,
  focusViewsPanel,
} from "@/lib/utils";
import { dispatchWorkItemCommand, gotoViewMapFromKeybindings } from "./appHelpers";
import { GOTO_CHAIN_TIMEOUT_MS } from "./types";
import { toggleAgentPanel } from "@/components/agent/agentSubject";
import { focusPrCommentFilter } from "@/features/pull-requests/PrCommentFilter";
import { resetUiScale, stepUiScale } from "@/lib/uiScale";
import { toggleKeyHints } from "@/lib/keyHints";
import { isZoomInKey } from "@/lib/usePreviewZoom";
import { bindFramePaneFocus, handlePaneCycleKey } from "@/lib/paneFocus";
import type { View } from "./types";

export interface UseKeyboardShortcutsParams {
  activeView: View;
  organizationsLength: number;
  crossOrgSummaryEnabled?: boolean;
  workItemViewsEnabled?: boolean;
  syncPending: boolean;
  syncAll: () => void;
  keybindings: KeybindingMap;
  navigateHistory: (dir: "back" | "forward") => void;
  openCommandPalette: () => void;
  openHelp: () => void;
  closeHelp: () => void;
  closeCommandPalette: () => void;
  setView: (view: View) => void;
  setSidebarCollapsed: Dispatch<SetStateAction<boolean>>;
  refreshCurrentView: () => void;
  focusNavigation: () => void;
}

export function useKeyboardShortcuts({
  activeView,
  organizationsLength,
  crossOrgSummaryEnabled = false,
  workItemViewsEnabled = true,
  syncPending,
  syncAll,
  keybindings,
  navigateHistory,
  openCommandPalette,
  openHelp,
  closeHelp,
  closeCommandPalette,
  setView,
  setSidebarCollapsed,
  refreshCurrentView,
  focusNavigation,
}: UseKeyboardShortcutsParams): void {
  useEffect(() => {
    // An iframe can gain focus before its images finish loading and onLoad
    // fires. Bind its current document as soon as focus enters it as well.
    function onWindowBlur() {
      const frame = document.activeElement;
      if (frame instanceof HTMLIFrameElement && frame.hasAttribute("srcdoc") && frame.sandbox.contains("allow-same-origin")) {
        bindFramePaneFocus(frame);
      }
    }
    const onPaneCycleKey = (event: KeyboardEvent) => { handlePaneCycleKey(event); };
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("keydown", onPaneCycleKey, true);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("keydown", onPaneCycleKey, true);
    };
  }, []);
  // Stable ref so the effects below don't need syncAll in their dep arrays
  // (it's a new lambda every render). The ref is always current.
  const syncAllRef = useRef(syncAll);
  syncAllRef.current = syncAll;
  // Reads settings that arrive after the listener was bound (read-only mode).
  const openCommandPaletteRef = useRef(openCommandPalette);
  openCommandPaletteRef.current = openCommandPalette;
  // These two switch behavior when the window crosses the narrow breakpoint,
  // which is not a dependency of the listener below either.
  const sidebarActionsRef = useRef({ setSidebarCollapsed, focusNavigation });
  sidebarActionsRef.current = { setSidebarCollapsed, focusNavigation };
  // The G chain runs in the capture phase so the second key wins over
  // grid-level single-letter shortcuts (S, P, C, …).
  useEffect(() => {
    let armed = false;
    let timer: number | null = null;

    function disarm() {
      armed = false;
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
    }

    const leaderKey = normalizeKey(keybindings.gotoLeader);
    const gotoViewKeys = gotoViewMapFromKeybindings(keybindings);

    function onKeyDownCapture(event: KeyboardEvent) {
      if (isImeComposing(event)) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      // A modal dialog owns the keyboard: no view switch may start behind it.
      if (isEditableTarget(event.target) || document.querySelector('[aria-modal="true"]')) {
        disarm();
        return;
      }
      if (armed) {
        const view = gotoViewKeys[normalizeKey(event.key)];
        disarm();
        if (view === "crossOrgSummary" && !crossOrgSummaryEnabled) return;
        if (view === "workItemViews" && !workItemViewsEnabled) {
          // Without this, the list would take the second key and open a review.
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (view && (view === "settings" || organizationsLength > 0)) {
          event.preventDefault();
          event.stopPropagation();
          setView(view);
        }
        return;
      }
      if (normalizeKey(event.key) === leaderKey) {
        armed = true;
        timer = window.setTimeout(disarm, GOTO_CHAIN_TIMEOUT_MS);
      }
    }

    window.addEventListener("keydown", onKeyDownCapture, true);
    return () => {
      window.removeEventListener("keydown", onKeyDownCapture, true);
      disarm();
    };
  }, [organizationsLength, keybindings, setView, crossOrgSummaryEnabled, workItemViewsEnabled]);

  useEffect(() => {
    const isWorkItemView =
      activeView === "myWorkItems" ||
      activeView === "workItemViews";

    function onGlobalKeyDown(event: KeyboardEvent) {
      // A modal dialog owns the keyboard: no key may move the focus or go back and forth behind it.
      const behindModal = !!document.querySelector('[aria-modal="true"]');
      // Alt+Left / Alt+Right: browser-like back/forward through visited views.
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !isEditableTarget(event.target)
      ) {
        event.preventDefault();
        if (!behindModal) navigateHistory(event.key === "ArrowLeft" ? "back" : "forward");
        return;
      }

      if (!event.defaultPrevented && matchesCombo(keybindings.commandPalette, event)) {
        event.preventDefault();
        openCommandPaletteRef.current();
        return;
      }

      if (
        !event.defaultPrevented &&
        matchesCombo(keybindings.openSearch, event) &&
        !behindModal &&
        organizationsLength > 0
      ) {
        event.preventDefault();
        if (activeView === "search") {
          focusFilterInput();
        } else {
          setView("search");
        }
        return;
      }

      if (!event.defaultPrevented && matchesCombo(keybindings.focusFilter, event)) {
        // Always claim the focus-filter combo so the browser's native find bar
        // never opens. Focusing the filter input is best-effort; views without
        // a filter simply swallow the shortcut instead of behaving
        // inconsistently.
        event.preventDefault();
        if (!behindModal) focusFilterInput(selectedFindText());
        return;
      }

      if (!event.defaultPrevented && matchesCombo(keybindings.refreshCurrentView, event)) {
        event.preventDefault();
        refreshCurrentView();
        return;
      }

      if (!event.defaultPrevented && matchesCombo(keybindings.applyStaged, event)) {
        if (isWorkItemView) {
          event.preventDefault();
          dispatchWorkItemCommand("apply-staged");
        }
        return;
      }

      if (event.defaultPrevented) {
        return;
      }

      // Escape and F1 keep their fixed behavior regardless of overrides. F1
      // types nothing, so it also works from a text box.
      if (event.key === "F1" || (matchesCombo(keybindings.help, event) && !isEditableTarget(event.target))) {
        event.preventDefault();
        openHelp();
        return;
      }

      if (matchesCombo(keybindings.toggleKeyHints, event) && !isEditableTarget(event.target)) {
        event.preventDefault();
        if (!behindModal) toggleKeyHints();
        return;
      }

      if (event.key === "Escape" && !event.altKey) {
        // Escape that cancels an IME conversion must not move focus out of the field.
        if (isImeComposing(event)) return;
        if (isEditableTarget(event.target) && focusPrimaryGrid()) {
          event.preventDefault();
          return;
        }
        closeHelp();
        closeCommandPalette();
        return;
      }

      // Focus-move shortcuts are now Ctrl-based, so their letters overlap text
      // editing keys. Skip them while a text input/editor is focused; Escape
      // already returns focus from an editor back to the grid.
      const keepsFocus = behindModal || isEditableTarget(event.target);

      if (!keepsFocus && matchesCombo(keybindings.focusNavigation, event)) {
        event.preventDefault();
        sidebarActionsRef.current.focusNavigation();
        return;
      }

      if (!keepsFocus && matchesCombo(keybindings.focusGrid, event)) {
        event.preventDefault();
        focusPrimaryGrid();
        return;
      }

      if (!keepsFocus && matchesCombo(keybindings.focusPreview, event)) {
        event.preventDefault();
        focusPrimaryPreview();
        return;
      }

      if (!keepsFocus && matchesCombo(keybindings.focusViewsPanel, event)) {
        if (activeView === "workItemViews") {
          event.preventDefault();
          focusViewsPanel();
        }
        return;
      }

      const prCommentKeys = !keepsFocus &&
        (activeView === "myReviews" || activeView === "myPullRequests");
      if (prCommentKeys && (
        matchesCombo(keybindings.focusComment, event) ||
        (event.key.toLowerCase() === "m" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey)
      )) {
        event.preventDefault();
        focusPullRequestCommentInput();
        return;
      }

      if (
        prCommentKeys && event.key.toLowerCase() === "f" &&
        !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey &&
        focusPrCommentFilter()
      ) {
        event.preventDefault();
        return;
      }

      if (
        prCommentKeys && event.shiftKey &&
        event.key.toLowerCase() === "m" && !event.ctrlKey && !event.metaKey && !event.altKey &&
        focusNextPullRequestThreadReply()
      ) {
        event.preventDefault();
        return;
      }

      if (!keepsFocus && matchesCombo(keybindings.focusComment, event)) {
        if (isWorkItemView) {
          event.preventDefault();
          focusWorkItemCommentInput();
        }
        return;
      }

      if (matchesCombo(keybindings.syncNow, event)) {
        event.preventDefault();
        if (organizationsLength > 0 && !syncPending) {
          syncAllRef.current();
        }
        return;
      }

      if (matchesCombo(keybindings.openSettings, event)) {
        event.preventDefault();
        setView("settings");
        return;
      }

      if (matchesCombo(keybindings.toggleSidebar, event)) {
        event.preventDefault();
        sidebarActionsRef.current.setSidebarCollapsed((collapsed) => !collapsed);
        return;
      }

      if (matchesCombo(keybindings.toggleAgent, event)) {
        event.preventDefault();
        toggleAgentPanel();
        return;
      }

      if (matchesCombo(keybindings.uiScaleUp, event)) {
        event.preventDefault();
        stepUiScale(1);
        return;
      }

      if (matchesCombo(keybindings.uiScaleDown, event)) {
        event.preventDefault();
        stepUiScale(-1);
        return;
      }

      if (matchesCombo(keybindings.uiScaleReset, event)) {
        event.preventDefault();
        resetUiScale();
        return;
      }

      // The default also takes the "+" key as typed on other layouts ("+", or
      // ";" on a Japanese one). Last, so a customized Ctrl+; or Ctrl++ wins.
      if (
        keybindings.uiScaleUp === "Ctrl+=" &&
        event.ctrlKey && !event.metaKey && !event.altKey && isZoomInKey(event)
      ) {
        event.preventDefault();
        stepUiScale(1);
        return;
      }

      // Suppress WebView/browser default shortcuts the app does not bind so
      // they cannot leak through as native behavior (Ctrl+P print dialog,
      // Ctrl+G find-next). Reached only after every app keybinding above has
      // had a chance to claim the event, so user-customized bindings still win.
      // Editable targets keep their normal text-editing path untouched.
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.key === "p" ||
          event.key === "P" ||
          event.key === "g" ||
          event.key === "G") &&
        !isEditableTarget(event.target)
      ) {
        event.preventDefault();
      }
    }

    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [activeView, organizationsLength, syncPending, keybindings, navigateHistory]);
}
