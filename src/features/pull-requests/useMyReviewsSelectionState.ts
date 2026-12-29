import { isAuthoredRow } from './toReviewSummary';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { listPullRequestChanges, prLocator, type ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { recordRecentPullRequest } from '@/lib/recentItems';
import { useGridFocusRestoration } from '@/lib/useGridFocusRestoration';
import { useKeyedGridSelection } from '@/lib/useKeyedGridSelection';
import { useLatestRef } from '@/lib/useLatestRef';
import { detectFileOverlaps } from '@/lib/prOverlap';
import { markSeen } from '@/lib/lastSeen';
import { parkGridFocus } from '@/lib/parkGridFocus';
import { acknowledgeReturn } from './reviewReturnTracking';
import { reviewSeenState } from './reviewFingerprint';
import { reviewTriageKey } from './myReviewsHelpers';
import type { MyReviewsSelectRequest } from './myReviewsTypes';

const NO_PRS: ReviewPullRequestSummary[] = [];

type SelectionStateInput = {
  list: string;
  sortedPrs: ReviewPullRequestSummary[];
  visibleSortedIndexes: number[];
  prFlatIndexes: number[];
  scrollRowIntoView: (flatIndex: number) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  rowRefs: React.RefObject<(HTMLDivElement | null)[]>;
  returnedKeys: Set<string>;
  setReturnedKeys: React.Dispatch<React.SetStateAction<Set<string>>>;
  setUpdatedKeys: React.Dispatch<React.SetStateAction<Set<string>>>;
  resultKeysSignature: string;
  hasGroupReorderFocus?: () => boolean;
  organizationId: string;
  selectRequest: MyReviewsSelectRequest | null | undefined;
  onSelectRequestHandled: (() => void) | undefined;
  onClearForSelectRequest: () => void;
};

export function useMyReviewsSelectionState({
  list,
  sortedPrs,
  visibleSortedIndexes,
  prFlatIndexes,
  scrollRowIntoView,
  containerRef,
  rowRefs,
  returnedKeys,
  setReturnedKeys,
  setUpdatedKeys,
  resultKeysSignature,
  hasGroupReorderFocus,
  selectRequest,
  onSelectRequestHandled,
  onClearForSelectRequest,
}: SelectionStateInput) {
  const { visiblePositions, selectedIndex, setSelectedIndex, selectedRow: selectedPr } =
    useKeyedGridSelection(list, sortedPrs, reviewTriageKey, visibleSortedIndexes);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [selectionAnchor, setSelectionAnchor] = useState<string | null>(null);
  const [overlapPopupOpen, setOverlapPopupOpen] = useState(false);
  const overlapButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingSelectRef = useRef<MyReviewsSelectRequest | null>(null);

  // MyReviewsGrid's rows are memoized (React.memo), so extendSelectionToIndex
  // and toggleSelectionAt — which every row's onClick calls — must keep a
  // stable identity across renders or the memoization is defeated on every
  // selection change. `sortedPrs`/`visibleSortedIndexes`/`selectedIndex`/
  // `selectionAnchor` all change often, so they are read through a ref
  // (refreshed every render) instead of being captured directly.
  const depsRef = useLatestRef({ sortedPrs, visibleSortedIndexes, selectedIndex, selectionAnchor });

  // ── Navigation helpers ─────────────────────────────────────────────────────
  function focusRow(index: number) {
    rowRefs.current[index]?.focus({ preventScroll: true });
  }

  function scrollPrIntoView(prIndex: number) {
    const flatIndex = prFlatIndexes[prIndex];
    if (flatIndex != null) scrollRowIntoView(flatIndex);
  }

  function selectVisiblePosition(position: number) {
    if (visibleSortedIndexes.length === 0) return;
    const clamped = Math.max(0, Math.min(position, visibleSortedIndexes.length - 1));
    const prIndex = visibleSortedIndexes[clamped];
    parkGridFocus(rowRefs.current[prIndex]);
    setSelectedIndex(prIndex);
    scrollPrIntoView(prIndex);
    window.setTimeout(() => focusRow(prIndex), 0);
  }

  // Called from the file review, which holds this from before later refreshes.
  const followRef = useLatestRef((pr: ReviewPullRequestSummary) => {
    const key = reviewTriageKey(pr);
    const index = sortedPrs.findIndex((row) => reviewTriageKey(row) === key);
    if (index < 0) return;
    // Votes in the list go to the marked rows, which are not the one just read.
    clearMultiSelection();
    setSelectedIndex(index);
    scrollPrIntoView(index);
  });
  const followPr = useCallback((pr: ReviewPullRequestSummary) => followRef.current(pr), [followRef]);

  function moveSelectionBy(delta: number) {
    const position = visiblePositions?.get(selectedIndex) ?? 0;
    selectVisiblePosition(position + delta);
  }

  const extendSelectionToIndex = useCallback((targetIndex: number, explicitAnchorKey?: string) => {
    const { sortedPrs, visibleSortedIndexes, selectedIndex, selectionAnchor } = depsRef.current;
    const anchorKey =
      explicitAnchorKey ??
      selectionAnchor ??
      reviewTriageKey(sortedPrs[selectedIndex] ?? sortedPrs[targetIndex]);
    const anchorPosition = visibleSortedIndexes.findIndex(
      (index) => reviewTriageKey(sortedPrs[index]) === anchorKey,
    );
    const targetPosition = visibleSortedIndexes.indexOf(targetIndex);
    if (anchorPosition < 0 || targetPosition < 0) return;
    const [from, to] =
      anchorPosition <= targetPosition
        ? [anchorPosition, targetPosition]
        : [targetPosition, anchorPosition];
    const keys = new Set<string>();
    for (let position = from; position <= to; position += 1) {
      const pr = sortedPrs[visibleSortedIndexes[position]];
      if (pr) keys.add(reviewTriageKey(pr));
    }
    setSelectionAnchor(anchorKey);
    setSelectedKeys(keys);
  }, []);

  // Ctrl+click adds or removes one row, seeding from the focused row so the
  // first Ctrl+click grows the selection instead of replacing it.
  const toggleSelectionAt = useCallback((targetIndex: number) => {
    const { sortedPrs, selectedIndex } = depsRef.current;
    const target = sortedPrs[targetIndex];
    if (!target) return;
    const key = reviewTriageKey(target);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.size === 0) {
        const current = sortedPrs[selectedIndex];
        if (current) next.add(reviewTriageKey(current));
      }
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setSelectionAnchor(key);
  }, []);

  const clearMultiSelection = useCallback(() => {
    setSelectedKeys((prev) => (prev.size > 0 ? new Set() : prev));
    setSelectionAnchor(null);
    setOverlapPopupOpen(false);
  }, []);

  // ── Effects ────────────────────────────────────────────────────────────────
  // Cross-link: switch org/filters/sections to reveal the target PR, then
  // remember it as pending so the resolution effect below can select it.
  useEffect(() => {
    if (!selectRequest) return;
    pendingSelectRef.current = selectRequest;
    onClearForSelectRequest();
    onSelectRequestHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectRequest?.requestId]);

  // Land a pending cross-link selection once its target PR appears in rows.
  useEffect(() => {
    const pending = pendingSelectRef.current;
    if (!pending) return;
    const targetIndex = sortedPrs.findIndex(
      (pr) =>
        pr.pullRequestId === pending.pullRequestId &&
        (!pending.repositoryId || pr.repositoryId === pending.repositoryId),
    );
    if (targetIndex < 0) return;
    pendingSelectRef.current = null;
    setSelectedIndex(targetIndex);
    window.setTimeout(() => {
      scrollPrIntoView(targetIndex);
      focusRow(targetIndex);
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedPrs]);

  const returnedKeysRef = useRef(returnedKeys);
  returnedKeysRef.current = returnedKeys;

  // Record recent PR immediately, but dwell briefly before clearing Returned /
  // Updated badges so rapid arrow navigation does not wipe unseen rows.
  useEffect(() => {
    if (!selectedPr) return;
    recordRecentPullRequest(selectedPr);
    if (isAuthoredRow(selectedPr)) return;
    const seen = reviewSeenState(selectedPr);
    const { key } = seen;
    const timer = window.setTimeout(() => {
      markSeen(seen);
      setUpdatedKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      if (returnedKeysRef.current.has(key)) {
        acknowledgeReturn(key);
        setReturnedKeys((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    }, 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPr]);

  // Focus restoration after background sync replaces DOM nodes.
  const { onFocusCapture: handleGridFocusCapture, onBlurCapture: handleGridBlurCapture } =
    useGridFocusRestoration({
      containerRef,
      restoreSignature: `${resultKeysSignature}#${selectedIndex}`,
      restoreFocus: () => {
        if (hasGroupReorderFocus?.()) return true;
        const node = rowRefs.current[selectedIndex];
        // A row still mounted in the window keeps the scroll position alone when
        // a sync refreshes the list while the reader has scrolled slightly.
        if (node?.isConnected) {
          if (document.activeElement !== node) node.focus({ preventScroll: true });
          return true;
        }
        scrollPrIntoView(selectedIndex);
        return false;
      },
    });

  // A hidden anchor breaks the next Shift move. Remove hidden keys before
  // paint so reopening a group cannot revive an old batch selection.
  useLayoutEffect(() => {
    if (!selectedKeys.size && !selectionAnchor) return;
    const visible = new Set(visibleSortedIndexes.map(index => reviewTriageKey(sortedPrs[index])));
    if (selectionAnchor && !visible.has(selectionAnchor)) setSelectionAnchor(null);
    const kept = new Set([...selectedKeys].filter(key => visible.has(key)));
    if (kept.size !== selectedKeys.size) setSelectedKeys(kept);
  }, [sortedPrs, visibleSortedIndexes, selectedKeys, selectionAnchor]);

  // ── Multi-selection / overlap ──────────────────────────────────────────────
  const selectedPrs = useMemo(() => {
    if (selectedKeys.size === 0) return selectedPr ? [selectedPr] : [];
    const targets = visibleSortedIndexes
      .map(index => sortedPrs[index])
      .filter(pr => selectedKeys.has(reviewTriageKey(pr)));
    return targets.length || !selectedPr ? targets : [selectedPr];
  }, [selectedKeys, sortedPrs, visibleSortedIndexes, selectedPr]);

  const isMultiSelect = selectedPrs.length >= 2;

  // One PR's file count is read by the status bar itself (SelectedFileCount).
  const changeQueries = useQueries({
    queries: (isMultiSelect ? selectedPrs : NO_PRS).map((pr) => ({
      queryKey: [
        'pullRequestChanges',
        pr.organizationId,
        pr.repositoryId,
        pr.pullRequestId,
      ],
      queryFn: () => listPullRequestChanges(prLocator(pr)),
      staleTime: 5 * 60_000,
    })),
  });

  const changesLoading = changeQueries.some((q) => q.isLoading);

  const overlap = useMemo(() => {
    if (!isMultiSelect) return { overlaps: [], fileCount: 0 };
    const prFileSets = selectedPrs.map((pr, i) => ({
      key: reviewTriageKey(pr),
      files: (changeQueries[i]?.data?.files ?? []).map((file) => file.path),
    }));
    return detectFileOverlaps(prFileSets);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMultiSelect, selectedPrs, changeQueries.map((q) => q.dataUpdatedAt).join('|')]);

  const prKeyToLabel = useMemo(() => {
    const map = new Map<string, string>();
    for (const pr of selectedPrs) {
      map.set(reviewTriageKey(pr), `#${pr.pullRequestId}`);
    }
    return map;
  }, [selectedPrs]);

  return {
    selectedIndex,
    setSelectedIndex,
    followPr,
    selectedKeys,
    selectionAnchor,
    overlapPopupOpen,
    setOverlapPopupOpen,
    overlapButtonRef,
    selectedPr,
    selectedPrs,
    isMultiSelect,
    changesLoading,
    overlap,
    prKeyToLabel,
    handleGridFocusCapture,
    handleGridBlurCapture,
    focusRow,
    scrollPrIntoView,
    selectVisiblePosition,
    moveSelectionBy,
    extendSelectionToIndex,
    toggleSelectionAt,
    clearMultiSelection,
  };
}
