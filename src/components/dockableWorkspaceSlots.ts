import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DockviewApi } from "dockview-react";
import { readStoredJson, writeStoredJson } from "@/lib/storage";

/** Height of a collapsed group: just its tab strip (`--dv-tabs-and-actions-container-height`). */
export const COLLAPSED_GROUP_HEIGHT = 28;

/**
 * Per-panel header content, read by the (frozen-at-mount) header actions
 * component through `useSyncExternalStore`, so a panel's header can change on
 * every render the same way its `content` does.
 */
export function createHeaderSlotStore() {
  let slots = new Map<string, ReactNode>();
  const listeners = new Set<() => void>();
  return {
    get: (id: string | undefined): ReactNode => (id ? slots.get(id) : undefined),
    set(next: Map<string, ReactNode>) {
      slots = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type HeaderSlotStore = ReturnType<typeof createHeaderSlotStore>;

/** Of `ids`, those whose folding would give their height to another group. */
function foldableOf(api: DockviewApi, ids: string[], folded: string[]): string[] {
  const viewOf = (id: string) => api.getPanel(id)?.api.group.element.closest(".dv-view");
  const alone = [...ids, ...folded].filter((id) => api.getPanel(id)?.api.group.panels.length === 1);
  const shrunk = new Set(alone.map(viewOf));
  return ids.filter((id) => {
    const group = api.getPanel(id)?.api.group;
    const view = viewOf(id);
    const siblings = view?.parentElement;
    if (group?.panels.length !== 1 || !siblings?.closest(".dv-split-view-container")?.classList.contains("dv-vertical")) {
      return false;
    }
    // Someone in the same column has to take the space.
    return [...siblings.children].some((other) => !shrunk.has(other));
  });
}

/** Which panes the workspace shows a Hide / Show control for, and which of them are folded now. */
export interface PaneFoldState {
  foldable: string[];
  folded: string[];
}

/**
 * Shrinks the group of each panel in `collapsedIds` down to its tab strip, and
 * restores it (to the height it had before collapsing) when it leaves the list.
 * `reapplyConstraints` puts back the group's normal min/max height.
 *
 * Panels in `emptyIds` are folded too, but only where that frees space: alone
 * in their group and in a column with something else to grow. `onEmptyFolded`
 * reports which of them are. Panels in `hiddenIds` (the user pressed Hide) follow
 * the same rule. The height of both is stored under `storageKey`, because the
 * persisted layout only remembers the strip.
 */
export function useCollapsedGroups({
  apiRef,
  panels,
  ready,
  storageKey,
  collapsedIds,
  emptyIds,
  hiddenIds,
  onEmptyFolded,
  onFoldState,
  reapplyConstraints,
}: {
  apiRef: { current: DockviewApi | null };
  panels: { current: { id: string; position?: unknown; fold?: unknown; initialHeight?: number; minHeight?: number }[] };
  ready: boolean;
  storageKey: string;
  collapsedIds: string[] | undefined;
  emptyIds: string[] | undefined;
  hiddenIds: string[];
  onEmptyFolded?: (ids: string[]) => void;
  onFoldState: (state: PaneFoldState) => void;
  reapplyConstraints: (api: DockviewApi, folded: Set<string>) => void;
}) {
  const heightsKey = `${storageKey}:emptyFoldHeights`;
  const [stored] = useState(() =>
    readStoredJson<Record<string, number>>(
      heightsKey,
      (raw) => (raw && typeof raw === "object" ? (raw as Record<string, number>) : undefined),
      {},
    ),
  );
  const expandedHeights = useRef(new Map(Object.entries(stored)));
  const autoHeights = useRef(new Map(Object.entries(stored)));
  const reported = useRef("");
  const reportedFold = useRef("");
  const sync = useRef(() => {});

  sync.current = () => {
    const api = apiRef.current;
    if (!api || !ready) return;
    const own = collapsedIds ?? [];
    // One by one, so that the last pane open in a column stays open.
    const hidden: string[] = [];
    for (const id of hiddenIds) hidden.push(...foldableOf(api, [id], [...own, ...hidden]));
    const auto = foldableOf(api, (emptyIds ?? []).filter((id) => !hidden.includes(id)), [...own, ...hidden]);
    const collapsed = new Set([...own, ...hidden, ...auto]);
    // The list always stays open, and a pane with `fold: false` brings its own control.
    const candidates = panels.current.filter((spec) => spec.position && spec.fold !== false).map((spec) => spec.id);
    for (const spec of panels.current) {
      const group = api.getPanel(spec.id)?.api.group;
      if (!group) continue;
      group.element.toggleAttribute("data-group-collapsed", collapsed.has(spec.id));
      if (candidates.includes(spec.id)) {
        // Folded, its controls must not stay in the tab order.
        group.element.querySelector(".dv-content-container")?.toggleAttribute("inert", collapsed.has(spec.id));
      }
      if (collapsed.has(spec.id)) {
        if (!expandedHeights.current.has(spec.id)) expandedHeights.current.set(spec.id, group.api.height);
        if (!own.includes(spec.id)) autoHeights.current.set(spec.id, expandedHeights.current.get(spec.id)!);
        if (group.api.height > COLLAPSED_GROUP_HEIGHT + 1) {
          group.api.setConstraints({ minimumHeight: 0, maximumHeight: COLLAPSED_GROUP_HEIGHT });
          group.api.setSize({ height: COLLAPSED_GROUP_HEIGHT });
        }
      } else if (expandedHeights.current.has(spec.id)) {
        const previous = expandedHeights.current.get(spec.id) ?? 0;
        expandedHeights.current.delete(spec.id);
        autoHeights.current.delete(spec.id);
        reapplyConstraints(api, collapsed);
        // Moved into another tab group: that group keeps its own height.
        if (group.panels.length > 1) continue;
        // A height at or below the minimum was not chosen by the user: a
        // layout restored while collapsed only remembers the strip, which
        // dockview clamps up to the minimum before it is recorded. Open to
        // half of the column then, like a fresh split.
        const column = group.element.closest<HTMLElement>(".dv-split-view-container")?.clientHeight ?? 0;
        const height = previous > (spec.minHeight ?? COLLAPSED_GROUP_HEIGHT + 1)
          ? previous
          : Math.max(spec.minHeight ?? 0, Math.round(column / 2)) || (spec.initialHeight ?? 200);
        group.api.setSize({ height });
      }
    }
    writeStoredJson(heightsKey, Object.fromEntries(autoHeights.current));
    if (reported.current !== auto.join(",")) {
      reported.current = auto.join(",");
      onEmptyFolded?.(auto);
    }
    const foldState = {
      foldable: api.hasMaximizedGroup()
        ? []
        : candidates.filter((id) => collapsed.has(id) || foldableOf(api, [id], [...collapsed]).length > 0),
      folded: candidates.filter((id) => collapsed.has(id)),
    };
    const foldKey = JSON.stringify(foldState);
    if (reportedFold.current !== foldKey) {
      reportedFold.current = foldKey;
      onFoldState(foldState);
    }
  };

  const collapsedKey = (collapsedIds ?? []).join(",");
  const emptyKey = (emptyIds ?? []).join(",");
  const hiddenKey = hiddenIds.join(",");
  useEffect(() => sync.current(), [ready, collapsedKey, emptyKey, hiddenKey]);

  // Moving a panel re-adds it at full size and resets its group's constraints,
  // and can change whether an empty one may fold at all.
  useEffect(() => {
    if (!ready) return;
    const layout = apiRef.current?.onDidLayoutChange(() => sync.current());
    const maximized = apiRef.current?.onDidMaximizedGroupChange(() => sync.current());
    return () => {
      layout?.dispose();
      maximized?.dispose();
    };
  }, [apiRef, ready]);
}
