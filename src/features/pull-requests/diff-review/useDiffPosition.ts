import { useLayoutEffect, useRef, useState, type RefObject, type SetStateAction } from "react";

type Position = { cursor: number | null; gaps: ReadonlySet<number> };
const folded = new Set<number>();

export function useDiffPosition(
  key: string | null,
  first: number | null,
  scrollRef: RefObject<HTMLDivElement | null>,
) {
  const [positions, setPositions] = useState(() => new Map<string, Position>());
  const offsets = useRef(new Map<string, { top: number; left: number }>());
  const { cursor, gaps } = (key && positions.get(key)) || { cursor: first, gaps: folded };
  function update(patch: (current: Position) => Partial<Position>) {
    if (!key) return;
    setPositions((previous) => {
      const current = previous.get(key) ?? { cursor: first, gaps: folded };
      return new Map(previous).set(key, { ...current, ...patch(current) });
    });
  }

  const previousKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const changed = previousKey.current !== key;
    previousKey.current = key;
    const saved = key && offsets.current.get(key);
    if (changed) el.scrollTo?.(saved || { top: 0, left: 0 });
    // A reader can scroll away from the selected line without moving it.
    if (cursor != null && !(changed && saved)) {
      el.querySelector<HTMLElement>(`[data-diff-line="${cursor}"]`)?.scrollIntoView?.({ block: "nearest" });
    }
    if (!key) return;
    const save = () => offsets.current.set(key, { top: el.scrollTop, left: el.scrollLeft });
    save();
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, [key, cursor, scrollRef]);

  return {
    cursor,
    expandedGaps: gaps,
    setCursor: (line: number | null) => update(() => ({ cursor: line })),
    setExpandedGaps: (value: SetStateAction<ReadonlySet<number>>) =>
      update((p) => ({ gaps: typeof value === "function" ? value(p.gaps) : value })),
  };
}
