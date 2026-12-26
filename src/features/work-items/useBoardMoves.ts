import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { commandErrorMessage, setWorkItemsState, type WorkItemSummary } from '@/lib/azdoCommands';
import { columnStateKey, workItemKey } from './BoardColumn';
import { invalidateWorkItemMutationCaches } from './queryKeys';

/** Unsaved moves of one card. `saved` is the state the server has now. */
type PendingMoves = { count: number; saved: string | null; anySaved: boolean; tail: Promise<void> };

/** Optimistic state changes for board cards, keyed by work item key. */
export function useBoardMoves(results: WorkItemSummary[], onError: (message: string) => void) {
  const queryClient = useQueryClient();
  const [overrides, setOverrides] = useState<Map<string, string | null>>(new Map());
  // Overrides of cards with moves still being saved must survive a refetch
  // that lands before the last save does.
  const pendingRef = useRef<Map<string, PendingMoves>>(new Map());
  // Fresh results are the truth (including changes made in the preview or by
  // someone else), so overrides for settled moves are dropped.
  useEffect(() => {
    setOverrides((current) => {
      if (current.size === 0) return current;
      const next = new Map([...current].filter(([key]) => pendingRef.current.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [results]);

  function override(key: string, state: string | null) {
    setOverrides((current) => new Map(current).set(key, state));
  }

  /** Shows `item` in `targetState` at once and saves after its earlier moves. */
  function moveItemToState(item: WorkItemSummary, targetState: string) {
    if (columnStateKey(item.state) === columnStateKey(targetState)) return;
    const key = workItemKey(item);
    override(key, targetState);
    const pending = pendingRef.current.get(key) ?? {
      count: 0,
      saved: item.state,
      anySaved: false,
      tail: Promise.resolve(),
    };
    pendingRef.current.set(key, pending);
    pending.count += 1;
    pending.tail = pending.tail.then(async () => {
      try {
        const [result] = await setWorkItemsState({
          organizationId: item.organizationId,
          projectId: item.projectId,
          workItemIds: [item.id],
          state: targetState,
        });
        if (result?.error) throw new Error(result.error);
        pending.saved = targetState;
        pending.anySaved = true;
      } catch (error) {
        // Roll back, unless a later move of the same card is still to be saved.
        if (pending.count === 1) override(key, pending.saved);
        onError(`Move failed: ${commandErrorMessage(error)}`);
      }
      pending.count -= 1;
      if (pending.count > 0) return;
      pendingRef.current.delete(key);
      if (pending.anySaved) invalidateWorkItemMutationCaches(queryClient);
    });
  }

  return { overrides, moveItemToState };
}
