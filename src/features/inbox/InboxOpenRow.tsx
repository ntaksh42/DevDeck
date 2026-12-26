import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { INBOX_ROW_HEIGHT } from "./InboxRow";
import type { InboxScroll } from "./inboxScroll";

/** Room for the details until they have been measured once. */
const INITIAL_HEIGHT = 260;

/** Measures the open row's details and keeps the open block in view. */
export function useInboxOpenRow({ scroll, index, itemId, open }: {
  scroll: InboxScroll;
  index: number;
  itemId: number | null;
  open: boolean;
}) {
  const [element, detailRef] = useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState(INITIAL_HEIGHT);
  const height = open ? measured : 0;

  useLayoutEffect(() => {
    if (!element) return;
    // A closed row's details stay mounted (they may hold a reply) but have no height.
    const read = () => setMeasured((current) => element.offsetHeight || current);
    read();
    if (typeof ResizeObserver === "undefined") return;
    // Flushed, so the rows below move in the same frame as the details grow.
    const observer = new ResizeObserver(() => flushSync(read));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  const placed = useRef<{ itemId: number | null; open: boolean }>({ itemId: null, open: false });
  useLayoutEffect(() => {
    const before = placed.current;
    placed.current = { itemId, open };
    if (before.itemId !== itemId || before.open !== open) scroll.open(index, height);
    else {
      scroll.move(index);
      scroll.resize(height);
    }
  }, [scroll, index, itemId, open, height]);

  return { detailRef, height };
}

/**
 * The details of the open row, laid over the room `InboxRows` keeps for them.
 * They sit beside the listbox in the DOM, not in it: a listbox holds options
 * only, and its keys must not reach the reply box.
 */
export function InboxOpenRow({ detailRef, index, open, height, loading, children }: {
  detailRef: (element: HTMLDivElement | null) => void;
  index: number;
  open: boolean;
  height: number;
  /** Keeps the last height while the next item loads, so the rows below do not jump twice. */
  loading: boolean;
  children: ReactNode;
}) {
  return (
    <div
      ref={detailRef}
      hidden={!open}
      className="absolute inset-x-0 border-b border-border bg-card shadow-[inset_3px_0_0_hsl(var(--primary))]"
      style={{ top: (index + 1) * INBOX_ROW_HEIGHT, minHeight: loading ? height : undefined }}
    >
      {children}
    </div>
  );
}
