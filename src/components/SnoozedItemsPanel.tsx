import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import {
  commandErrorMessage,
  listSnoozedItems,
  unsnoozeItem,
  type SnoozeItemType,
  type SnoozedItemSummary,
} from "@/lib/azdoCommands";
import { formatSnoozeUntil } from "@/lib/snoozePresets";
import { pushToast } from "@/lib/toast";
import { focusPrimaryGrid } from "@/lib/utils";
import { openExternalUrl } from "@/lib/openExternal";
import { LoadingState, ErrorState } from "@/components/StateDisplay";

// List of items the user has snoozed for the given type, with an unsnooze
// action. Unsnoozing invalidates both the snoozed list and the owning grid's
// query so the row reappears immediately.
export function SnoozedItemsPanel({
  organizationId,
  itemType,
  onUnsnoozed,
  fallbackItems,
}: {
  organizationId: string;
  itemType: SnoozeItemType;
  // Invalidate the owning grid's query so the unsnoozed row reappears.
  onUnsnoozed: () => void;
  // Details for items the backend cannot resolve from its cache (e.g. work
  // items snoozed from a view that are not assigned to the user), keyed by itemKey.
  fallbackItems?: ReadonlyMap<string, Pick<SnoozedItemSummary, "title" | "subtitle" | "webUrl">>;
}) {
  const queryClient = useQueryClient();
  const listRef = useRef<HTMLDivElement>(null);
  const query = useQuery({
    queryKey: ["snoozedItems", itemType, organizationId],
    queryFn: () => listSnoozedItems({ organizationId, itemType }),
    enabled: !!organizationId,
    staleTime: 60_000,
  });

  const unsnooze = useMutation({
    mutationFn: ({ itemKey }: { itemKey: string; index: number }) =>
      unsnoozeItem({ organizationId, itemType, itemKey }),
    onSuccess: (_data, { index }) => {
      onUnsnoozed();
      void queryClient
        .invalidateQueries({ queryKey: ["snoozedItems", itemType] })
        .then(() => window.setTimeout(() => focusAfterRemoval(index), 0));
    },
    onError: (error) => pushToast(`Unsnooze failed: ${commandErrorMessage(error)}`),
  });

  // The used button leaves with its row: continue on the item that took its
  // place, or on the grid when none is left.
  function focusAfterRemoval(index: number) {
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>("[data-unsnooze]");
    if (buttons?.length) buttons[Math.min(index, buttons.length - 1)].focus();
    else if (!focusPrimaryGrid()) {
      document.querySelector<HTMLElement>("[data-grid-focus-fallback='true']")?.focus();
    }
  }

  if (query.isLoading) return <LoadingState />;
  if (query.isError) return <ErrorState message={commandErrorMessage(query.error)} onRetry={() => void query.refetch()} />;

  const items = (query.data ?? []).map((item) => {
    const fallback = item.title === null ? fallbackItems?.get(item.itemKey) : undefined;
    return fallback ? { ...item, ...fallback } : item;
  });
  if (items.length === 0) {
    return (
      <div className="flex min-h-24 flex-col items-center justify-center gap-1 text-sm text-muted-foreground">
        <Clock className="h-5 w-5" aria-hidden="true" />
        <span>No snoozed items.</span>
      </div>
    );
  }

  return (
    <div ref={listRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {items.map((item, index) => (
        <div
          key={item.itemKey}
          className="flex items-center gap-2 border-b border-border px-2 py-1.5 text-sm hover:bg-muted/50"
        >
          <div className="flex min-w-0 flex-1 flex-col">
            <button
              type="button"
              onClick={() => {
                if (item.webUrl) openExternalUrl(item.webUrl);
              }}
              disabled={!item.webUrl}
              className="truncate text-left font-medium text-foreground hover:underline disabled:cursor-default disabled:no-underline"
              title={item.title ?? item.itemKey}
            >
              {item.title ?? item.itemKey}
            </button>
            <span className="truncate text-xs text-muted-foreground">
              {item.subtitle ? `${item.subtitle} · ` : ""}
              Until {formatSnoozeUntil(item.snoozeUntil)}
            </span>
          </div>
          <button
            type="button"
            data-unsnooze="true"
            onClick={() => unsnooze.mutate({ itemKey: item.itemKey, index })}
            disabled={unsnooze.isPending}
            className="shrink-0 rounded border border-border bg-card px-2 py-0.5 text-xs hover:bg-secondary disabled:opacity-50"
          >
            Unsnooze
          </button>
        </div>
      ))}
    </div>
  );
}
