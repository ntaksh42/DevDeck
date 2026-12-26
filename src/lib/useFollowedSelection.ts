import { useEffect, useRef, useState } from "react";
import { clamp } from "@/lib/utils";

/**
 * A list's selected index that stays on the same item when a refresh adds,
 * removes or reorders rows. When the item itself left the list, the row that
 * took its place is selected.
 *
 * The index is corrected while rendering, not in an effect: an effect commits
 * one render with whatever row sits at the old index, which loads that row's
 * preview and unmounts (and empties) an editor open on the selected item.
 *
 * `selectedIdRef` holds the id being followed. Set it together with
 * `setSelectedIndex` for an explicit pick, so an update landing in the same
 * render follows the new pick. It is null once the list unmounts.
 */
export function useFollowedSelection(items: readonly { id: number }[]) {
  const [index, setSelectedIndex] = useState(0);
  const [followedItems, setFollowedItems] = useState(items);
  const selectedIdRef = useRef<number | null>(null);
  const lastIndex = Math.max(items.length - 1, 0);

  if (followedItems !== items) {
    setFollowedItems(items);
    const kept = selectedIdRef.current === null
      ? -1
      : items.findIndex((item) => item.id === selectedIdRef.current);
    setSelectedIndex((value) => (kept >= 0 ? kept : clamp(value, 0, lastIndex)));
  }

  const selectedIndex = clamp(index, 0, lastIndex);
  const selectedId = items[selectedIndex]?.id ?? null;
  useEffect(() => {
    selectedIdRef.current = selectedId;
    return () => {
      selectedIdRef.current = null;
    };
  }, [selectedId]);

  return { selectedIndex, setSelectedIndex, selectedIdRef };
}
