import type React from 'react';
import type { WorkItemSummary } from '@/lib/azdoCommands';
import {
  isEditableTarget,
  focusFilterInput,
  focusWorkItemCommentInput,
  revealCommentPanel,
  focusPrimaryPreview,
  markdownLink,
  hasTextSelectionWithin,
} from '@/lib/utils';
import { openExternalUrl } from '@/lib/openExternal';
import { copyRowsAsLinks, copyRowsAsTable } from '@/lib/clipboardTable';
import { toggleTriageArchived } from '@/lib/triage';
import {
  workItemSummaryKey,
  workItemTriageSnapshot,
  type FilterableColumn,
  type WiSortKey,
} from './workItemsGridHelpers';
import { workItemCopyColumns } from './workItemCopyColumns';

export interface WiKeyHandlerDeps {
  selectedIndex: number;
  displayed: WorkItemSummary[];
  checkedIds: Set<string>;
  checkedItems: WorkItemSummary[];
  visibleColumns: WiSortKey[];
  extraColumns: string[];
  extraColumnLabel?: (referenceName: string) => string;
  openFilterCol: FilterableColumn | null;
  triageScope: string | undefined;
  snoozeEnabled: boolean;
  snoozeTargetRef: React.RefObject<WorkItemSummary[]>;
  rowRefs: React.RefObject<(HTMLDivElement | null)[]>;
  moveSelection: (index: number) => void;
  setOpenFilterCol: (col: FilterableColumn | null) => void;
  setFilterAnchorRect: (rect: DOMRect | null) => void;
  setBulkAssignOpen: (open: boolean) => void;
  setBulkStateOpen: (open: boolean) => void;
  setBulkPriorityOpen: (open: boolean) => void;
  setColumnMenuRect: React.Dispatch<React.SetStateAction<DOMRect | null>>;
  setCopyToast: (msg: string | null) => void;
  setFocusCommentRequest: React.Dispatch<React.SetStateAction<number>>;
  setResultCommentRequest: React.Dispatch<React.SetStateAction<number>>;
  setTriageVersion: React.Dispatch<React.SetStateAction<number>>;
  setSnoozeAnchorRect: (rect: DOMRect | null) => void;
  setOpenAssigneeRequest: React.Dispatch<React.SetStateAction<number>>;
  setOpenStateRequest: React.Dispatch<React.SetStateAction<number>>;
  setOpenPriorityRequest: React.Dispatch<React.SetStateAction<number>>;
  setOpenFieldRequest: React.Dispatch<React.SetStateAction<number>>;
  handleCheckboxChange: (index: number, checked: boolean, shiftKey: boolean) => void;
  clearCheckedIds: () => void;
  selectRangeTo: (index: number, anchorIndex?: number) => void;
}

/** Asks the preview for an editor, first bringing it up when another dock tab hides it. */
function openPreviewEditor(setRequest: React.Dispatch<React.SetStateAction<number>>) {
  const request = () => setRequest((value) => value + 1);
  if (!revealCommentPanel("preview", request)) request();
}

export function createWiKeyHandler(deps: WiKeyHandlerDeps): (e: React.KeyboardEvent) => void {
  return (e) => {
    if (e.defaultPrevented) return;
    const {
      selectedIndex, displayed, checkedIds, checkedItems, visibleColumns, extraColumns, extraColumnLabel,
      openFilterCol, triageScope,
      snoozeEnabled, snoozeTargetRef, rowRefs, moveSelection, setOpenFilterCol,
      setFilterAnchorRect, setBulkAssignOpen, setBulkStateOpen, setBulkPriorityOpen,
      setColumnMenuRect, setCopyToast, setFocusCommentRequest, setResultCommentRequest, setTriageVersion,
      setSnoozeAnchorRect, setOpenAssigneeRequest, setOpenStateRequest,
      setOpenPriorityRequest, setOpenFieldRequest, handleCheckboxChange, clearCheckedIds,
      selectRangeTo,
    } = deps;
    // Keys typed in the preview bubble up here too. Leave Enter/Space on a
    // button or link to the browser so it activates the control (e.g. the
    // preview header's zoom or layout toggle) instead of refocusing the preview.
    if (
      (e.key === "Enter" || e.key === " ") &&
      !e.ctrlKey && !e.metaKey && !e.altKey &&
      e.target instanceof Element &&
      e.target.closest("button, a[href], [role='button']")
    ) {
      return;
    }
    if (isEditableTarget(e.target)) {
      if (e.key === "Escape") {
        e.preventDefault();
        moveSelection(selectedIndex);
      }
      return;
    }
    if (e.key === "Escape") {
      if (openFilterCol) {
        setOpenFilterCol(null);
        setFilterAnchorRect(null);
        return;
      }
      // Drop the row multi-selection before the popups/filters, since it is the
      // most recent thing the user built up.
      if (checkedIds.size > 0) {
        e.preventDefault();
        clearCheckedIds();
        return;
      }
      setBulkAssignOpen(false);
      setBulkStateOpen(false);
      setBulkPriorityOpen(false);
      setColumnMenuRect(null);
      return;
    }
    // Single-letter shortcuts must not swallow app-level chords such as
    // Ctrl+K (palette) or Ctrl+S (apply staged changes).
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter" && displayed.length > 0) {
        e.preventDefault();
        const item = displayed[selectedIndex];
        if (item?.webUrl) openExternalUrl(item.webUrl);
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "c" || e.key === "C") && !hasTextSelectionWithin(e.target)) {
        // Copies every checked row, falling back to the focused row when the
        // user has not checked anything, as a table for pasting into email.
        // `c` alone stays the single-row URL copy.
        e.preventDefault();
        const targets =
          checkedItems.length > 0
            ? checkedItems
            : displayed[selectedIndex]
              ? [displayed[selectedIndex]]
              : [];
        // Ctrl+Shift+C copies one link per row ("Copy as Link").
        if (e.shiftKey) {
          void copyRowsAsLinks(
            targets,
            (item) => ({ text: `#${item.id} ${item.title}`, url: item.webUrl }),
            setCopyToast,
          );
        } else {
          void copyRowsAsTable(targets, workItemCopyColumns(visibleColumns, extraColumns, extraColumnLabel), setCopyToast);
        }
      }
      return;
    }
    if (e.key === "/") {
      e.preventDefault();
      focusFilterInput();
      return;
    }
    if (displayed.length === 0) return;
    if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const next = Math.max(
        0,
        Math.min(selectedIndex + (e.key === "ArrowDown" ? 1 : -1), displayed.length - 1),
      );
      // With nothing checked yet the focused row is the anchor; afterwards the
      // stored anchor keeps successive presses growing the same range.
      selectRangeTo(next, checkedIds.size === 0 ? selectedIndex : undefined);
      moveSelection(next);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") {
      e.preventDefault();
      moveSelection(selectedIndex + 1);
    } else if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") {
      e.preventDefault();
      moveSelection(selectedIndex - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      moveSelection(0);
    } else if (e.key === "End") {
      e.preventDefault();
      moveSelection(displayed.length - 1);
    } else if (e.key === "PageDown") {
      e.preventDefault();
      moveSelection(selectedIndex + 10);
    } else if (e.key === "PageUp") {
      e.preventDefault();
      moveSelection(selectedIndex - 10);
    } else if (e.key === "Enter" || e.key === "ArrowRight") {
      e.preventDefault();
      focusPrimaryPreview();
    } else if (e.key === "o" || e.key === "O") {
      e.preventDefault();
      const item = displayed[selectedIndex];
      if (item?.webUrl) openExternalUrl(item.webUrl);
    } else if (e.key === "c" || e.key === "C") {
      const item = displayed[selectedIndex];
      if (item?.webUrl) {
        void navigator.clipboard.writeText(item.webUrl).then(() => {
          setCopyToast("URL copied");
          window.setTimeout(() => setCopyToast(null), 2000);
        });
      }
    } else if (e.key === "l" || e.key === "L") {
      const item = displayed[selectedIndex];
      if (item?.webUrl) {
        void navigator.clipboard
          .writeText(markdownLink(`#${item.id} ${item.title}`, item.webUrl))
          .then(() => {
            setCopyToast("Markdown link copied");
            window.setTimeout(() => setCopyToast(null), 2000);
          });
      }
    } else if (e.key === " ") {
      e.preventDefault();
      const item = displayed[selectedIndex];
      if (item) {
        const key = `${item.organizationId}:${item.projectId}:${item.id}`;
        handleCheckboxChange(selectedIndex, !checkedIds.has(key), false);
      }
    } else if (e.key === "m" || e.key === "M") {
      e.preventDefault();
      if (!revealCommentPanel("preview", () => focusWorkItemCommentInput())) {
        setFocusCommentRequest((value) => value + 1);
      }
    } else if (e.key === "u" || e.key === "U") {
      window.dispatchEvent(new CustomEvent("azdodeck:work-items:undo-apply"));
    } else if ((e.key === "e" || e.key === "E") && triageScope) {
      e.preventDefault();
      const item = displayed[selectedIndex];
      if (item) {
        toggleTriageArchived(
          triageScope,
          workItemSummaryKey(item),
          workItemTriageSnapshot(item),
        );
        setTriageVersion((value) => value + 1);
      }
    } else if ((e.key === "z" || e.key === "Z") && snoozeEnabled) {
      e.preventDefault();
      const item = displayed[selectedIndex];
      if (item) {
        snoozeTargetRef.current = checkedItems.length > 0 ? [...checkedItems] : [item];
        const rowEl = rowRefs.current[selectedIndex];
        setSnoozeAnchorRect(rowEl?.getBoundingClientRect() ?? null);
      }
    } else if (e.key === "a" || e.key === "A") {
      e.preventDefault();
      if (checkedItems.length > 0) {
        setBulkStateOpen(false);
        setBulkPriorityOpen(false);
        setBulkAssignOpen(true);
      } else {
        openPreviewEditor(setOpenAssigneeRequest);
      }
    } else if (e.key === "s" || e.key === "S") {
      e.preventDefault();
      if (checkedItems.length > 0) {
        setBulkAssignOpen(false);
        setBulkPriorityOpen(false);
        setBulkStateOpen(true);
      } else {
        openPreviewEditor(setOpenStateRequest);
      }
    } else if (e.key === "p" || e.key === "P") {
      e.preventDefault();
      if (checkedItems.length > 0) {
        setBulkAssignOpen(false);
        setBulkStateOpen(false);
        setBulkPriorityOpen(true);
      } else {
        openPreviewEditor(setOpenPriorityRequest);
      }
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      openPreviewEditor(setOpenFieldRequest);
    } else if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      setResultCommentRequest((value) => value + 1);
    }
  };
}
