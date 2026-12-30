import { isEditableTarget, focusPrimaryPreview, hasTextSelectionWithin } from '@/lib/utils';
import { openExternalUrl } from '@/lib/openExternal';
import { copyRowsAsLinks, copyRowsAsTable } from '@/lib/clipboardTable';
import { prLinkTarget, reviewCopyColumns } from './prCopyColumns';
import { toggleTriageArchived } from '@/lib/triage';
import { isFromSidePanel, reviewTriageKey, reviewTriageSnapshot } from './myReviewsHelpers';
import { copyPrMarkdownLink } from './copyPrMarkdownLink';
import { openPrDiffReview } from './diff-review/openPrDiffReview';
import { requestCompleteInPreview, requestFailedRunInPreview } from './PrActionBar';
import { openReviewerAdder } from './PrReviewerAdder';
import type { useMyReviewsGrid } from './useMyReviewsGrid';
import { isAuthoredRow } from './toReviewSummary';
import { createdNextAction, nextActionableIndex } from './nextAction';

export function prGridKeyboard(
  g: ReturnType<typeof useMyReviewsGrid>,
  filterBar: { onOpen: () => void },
  bulkReview: { request: () => void },
  openLinkedWorkItems: () => void,
  openResultCommentMode: () => void,
) {
  return function handleKeyDown(e: React.KeyboardEvent) {
    if (isFromSidePanel(e.target)) return;
    const editable = isEditableTarget(e.target);
    if (e.key === 'Escape' && !editable && !g.openFilterCol && (g.showDone || g.showSnoozed)) {
      e.preventDefault();
      g.leaveStateView();
      return;
    }
    const buttonTarget = (e.target instanceof HTMLElement ? e.target : null)?.closest('button');

    // The snoozed panel replaces the inbox grid, but this handler still sits on
    // the shared container. Without this guard the shortcuts below would act on
    // `sortedPrs` — voting on or archiving a PR the user cannot see.
    if (g.showSnoozed) return;

    if (editable) {
      if (e.key === 'Escape') {
        e.preventDefault();
        g.setTextFilter('');
        (e.target as HTMLElement).blur();
      } else if (e.key === 'ArrowDown' && !(e.target instanceof HTMLSelectElement) && g.visibleSortedIndexes.length > 0) {
        e.preventDefault();
        const position = g.visibleSortedIndexes.indexOf(g.selectedIndex);
        g.selectVisiblePosition(position < 0 ? 0 : position);
      }
      return;
    }

    if (buttonTarget && (e.key === 'Enter' || e.key === ' ')) return;

    // Escape drops the row multi-selection first — it is the most recent thing
    // the user built up. Handled before the filter/vote shortcuts below so a
    // multi-selection never survives an Escape.
    if (e.key === 'Escape' && !g.openFilterCol && g.selectedKeys.size > 0) {
      e.preventDefault();
      g.clearMultiSelection();
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') {
        e.preventDefault();
        const pr = g.sortedPrs[g.selectedIndex];
        if (pr?.webUrl) openExternalUrl(pr.webUrl);
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'c' || e.key === 'C') && !hasTextSelectionWithin(e.target)) {
        // Copies the whole shift-selection as a table; `c` alone stays the
        // single-row URL copy.
        e.preventDefault();
        if (e.shiftKey) void copyRowsAsLinks(g.selectedPrs, prLinkTarget, g.setCopyToast, 1500);
        else void copyRowsAsTable(g.selectedPrs, reviewCopyColumns(g.visibleColumns), g.setCopyToast, 1500);
      }
      return;
    }

    if (g.authored && (e.key === 'n' || e.key === 'N')) {
      e.preventDefault();
      const actions = g.visibleSortedIndexes.map(index => {
        const pr = g.sortedPrs[index];
        return isAuthoredRow(pr) ? createdNextAction(pr) : 'done';
      });
      const next = nextActionableIndex(actions, g.visibleSortedIndexes.indexOf(g.selectedIndex), e.key === 'N' ? -1 : 1);
      if (next >= 0) {
        g.clearMultiSelection();
        g.selectVisiblePosition(next);
      }
      return;
    }
    if (e.key === '/') {
      e.preventDefault();
      filterBar.onOpen();
      return;
    }
    if (e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      g.setShowDrafts((v) => !v);
      return;
    }
    if (e.key === 'b' || e.key === 'B') { e.preventDefault(); g.setGroupBy((v) => (v === 'status' ? 'repository' : 'status')); return; }
    if (e.key === '\\') { e.preventDefault(); g.setMaximized((v) => !v); return; }
    if (e.key === 'o' || e.key === 'O') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr?.webUrl) openExternalUrl(pr.webUrl);
      return;
    }
    if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      openLinkedWorkItems();
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      openResultCommentMode();
      return;
    }
    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr) {
        toggleTriageArchived(g.triageScope, reviewTriageKey(pr), reviewTriageSnapshot(pr));
        g.setTriageVersion((v) => v + 1);
      }
      return;
    }
    if (e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr) {
        g.snoozeTargetRef.current = [...g.selectedPrs];
        // rowRefs keeps entries for rows that have since unmounted (the array
        // is indexed absolutely and never shortened), and a detached node
        // measures as an all-zero rect that would pin the menu to the corner.
        const rowEl = g.rowRefs.current[g.selectedIndex];
        const anchorEl = rowEl?.isConnected ? rowEl : g.containerRef.current;
        g.setSnoozeAnchorRect(anchorEl?.getBoundingClientRect() ?? null);
      }
      return;
    }
    if (e.shiftKey && e.key.toUpperCase() === 'C') { e.preventDefault(); if (!e.repeat) requestCompleteInPreview(); return; }
    if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr?.webUrl) {
        void navigator.clipboard.writeText(pr.webUrl).then(
          () => { g.setCopyToast('URL copied'); setTimeout(() => g.setCopyToast(null), 1500); },
          () => { g.setCopyToast('Copy failed'); setTimeout(() => g.setCopyToast(null), 1500); },
        );
      }
      return;
    }
    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr) copyPrMarkdownLink(pr, g.setCopyToast);
      return;
    }
    if (e.key === 'v' || e.key === 'V') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr) {
        const queue = g.visibleSortedIndexes.map((index) => g.sortedPrs[index]).filter(Boolean);
        openPrDiffReview(pr, undefined, {
          queue,
          onSelectPr: g.followPr,
        });
      }
      return;
    }
    if (e.key === '+') { e.preventDefault(); openReviewerAdder(); return; }
    if (e.key === 'i' || e.key === 'I') { e.preventDefault(); bulkReview.request(); return; }
    if (e.key === 'a' || e.key === 'A') { e.preventDefault(); g.voteSelected(10, 'Approve'); return; }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); g.voteSelected(5, 'Suggestions'); return; }
    if (e.key === 'w' || e.key === 'W') { e.preventDefault(); g.voteSelected(-5, 'Wait'); return; }
    if (e.key === 'x' || e.key === 'X') { e.preventDefault(); g.voteSelected(-10, 'Reject'); return; }
    if (e.key === '0') { e.preventDefault(); g.voteSelected(0, 'No vote'); return; }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (g.openFilterCol) { g.setOpenFilterCol(null); g.setFilterAnchorRect(null); return; }
      g.clearAllFilters();
      return;
    }
    if (g.visibleSortedIndexes.length === 0) return;
    if (e.shiftKey && e.key === 'Enter') { e.preventDefault(); if (!e.repeat) requestFailedRunInPreview(); return; }
    if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const position = g.visibleSortedIndexes.indexOf(g.selectedIndex);
      const base = position < 0 ? 0 : position;
      const nextPosition = Math.max(
        0,
        Math.min(base + (e.key === 'ArrowDown' ? 1 : -1), g.visibleSortedIndexes.length - 1),
      );
      const targetIndex = g.visibleSortedIndexes[nextPosition];
      const anchorKey =
        g.selectionAnchor ??
        reviewTriageKey(g.sortedPrs[g.selectedIndex] ?? g.sortedPrs[targetIndex]);
      g.setSelectedIndex(targetIndex);
      g.scrollPrIntoView(targetIndex);
      window.setTimeout(() => g.focusRow(targetIndex), 0);
      g.extendSelectionToIndex(targetIndex, anchorKey);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(1);
    } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(-1);
    } else if (e.key === 'Home') {
      e.preventDefault(); g.clearMultiSelection(); g.selectVisiblePosition(0);
    } else if (e.key === 'End') {
      e.preventDefault(); g.clearMultiSelection(); g.selectVisiblePosition(g.visibleSortedIndexes.length - 1);
    } else if (e.key === 'PageDown') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(10);
    } else if (e.key === 'PageUp') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(-10);
    } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
      e.preventDefault(); focusPrimaryPreview();
    }
  };
}
