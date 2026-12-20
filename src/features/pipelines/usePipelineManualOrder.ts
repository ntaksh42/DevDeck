import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { moveColumnTo, useColumnDrag } from "@/lib/columnDrag";
import { findBoardHeader, loadBoardManualOrder, saveBoardManualOrder } from "./pipelineBoard";
import { subscriptionKey, type PipelineSubscription } from "./pipelineSubscriptionsStorage";

/**
 * Manual order of the watched pipelines. Reordering works in every sort mode:
 * `seedOrder` returns the order currently shown when it is not the manual one,
 * so the move starts from what the user sees, and `onReorder` lets the board
 * switch its sort to Manual.
 */
export function usePipelineManualOrder(
  subscriptions: PipelineSubscription[],
  rootEl: HTMLElement | null,
  options: { seedOrder?: () => string[] | null; onReorder?: () => void } = {},
) {
  const [manualOrder, setManualOrder] = useState(loadBoardManualOrder);
  const pendingFocus = useRef<string | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  function reorder(from: string, to: string, keepFocus = false) {
    const keys = new Set(subscriptions.map((sub) => subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId)));
    if (from === to || !keys.has(from) || !keys.has(to)) return;
    if (keepFocus) pendingFocus.current = from;
    const seed = optionsRef.current.seedOrder?.() ?? null;
    setManualOrder((current) => {
      const base = seed ?? current;
      const order = [...new Set([...base.filter((key) => keys.has(key)), ...keys])];
      return moveColumnTo(order, from, to);
    });
    optionsRef.current.onReorder?.();
  }
  const pipelineDrag = useColumnDrag(reorder);
  useEffect(() => saveBoardManualOrder(manualOrder), [manualOrder]);
  useLayoutEffect(() => {
    const key = pendingFocus.current;
    if (key === null) return;
    pendingFocus.current = null;
    findBoardHeader(rootEl, key)?.focus();
  }, [manualOrder, rootEl]);
  return { manualOrder, pipelineDrag, reorderPipeline: reorder };
}
