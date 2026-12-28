import { useEffect, useRef, useState } from "react";
import { keepListPlace, listPlace } from "@/lib/listPlaces";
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
 *
 * `list` names the list among all lists of the app: its item is selected again
 * when the reader comes back from another view.
 */
export function useFollowedSelection(list: string, items: readonly { id: number }[]) {
  // The item to come back to, until the items have loaded.
  const wantedRef = useRef(listPlace(list).selected);
  const wantedIndex = () => {
    const wanted = wantedRef.current;
    if (!wanted) return -1;
    const found = items.findIndex((item) => String(item.id) === wanted.key);
    return found >= 0 ? found : wanted.index;
  };
  const [index, setSelectedIndex] = useState(() => Math.max(wantedIndex(), 0));
  const [followedItems, setFollowedItems] = useState(items);
  const selectedIdRef = useRef<number | null>(null);
  const lastIndex = Math.max(items.length - 1, 0);

  if (followedItems !== items) {
    setFollowedItems(items);
    const kept = selectedIdRef.current === null
      ? wantedIndex()
      : items.findIndex((item) => item.id === selectedIdRef.current);
    setSelectedIndex((value) => clamp(kept >= 0 ? kept : value, 0, lastIndex));
  }

  const selectedIndex = clamp(index, 0, lastIndex);
  const selectedId = items[selectedIndex]?.id ?? null;
  useEffect(() => {
    selectedIdRef.current = selectedId;
    return () => {
      selectedIdRef.current = null;
    };
  }, [selectedId]);
  useEffect(() => {
    if (selectedId === null) return;
    wantedRef.current = undefined;
    keepListPlace(list, { selected: { key: String(selectedId), index: selectedIndex } });
  }, [list, selectedId, selectedIndex]);

  return { selectedIndex, setSelectedIndex, selectedIdRef };
}
