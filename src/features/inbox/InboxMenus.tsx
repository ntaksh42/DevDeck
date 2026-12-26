import type { RefObject } from "react";
import { ColumnFilterDropdown } from "@/components/ColumnFilterDropdown";
import { SnoozeMenu } from "@/components/SnoozeMenu";
import { toggleColumnFilterValue } from "@/lib/columnFilters";
import type { InboxFilterColumn } from "./inboxColumnFilters";
import type { InboxEntry } from "./inboxPresentation";
import type { useInboxReminder } from "./useInboxReminder";

type ColumnFilters = Partial<Record<InboxFilterColumn, Set<string>>>;

/** The value filter under a column header. */
export function InboxColumnFilterMenu({ column, anchorRect, values, filters, onChange, restoreFocusRef, onClose }: {
  column: InboxFilterColumn;
  anchorRect: DOMRect;
  values: string[];
  filters: ColumnFilters;
  onChange: (update: (prev: ColumnFilters) => ColumnFilters) => void;
  restoreFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  return (
    <ColumnFilterDropdown
      anchorRect={anchorRect}
      allValues={values}
      activeValues={filters[column]}
      onToggle={(value) => onChange((prev) => toggleColumnFilterValue(prev, column, value, values))}
      onClearAll={() =>
        onChange((prev) => {
          const { [column]: _, ...rest } = prev;
          return rest;
        })
      }
      onUncheckAll={() => onChange((prev) => ({ ...prev, [column]: new Set<string>() }))}
      restoreFocusRef={restoreFocusRef}
      onClose={onClose}
    />
  );
}

/** Z: when the item comes back. W: when to be reminded if nobody answered. */
export function InboxTimeMenu({ kind, rect, entry, reminder, onSnooze, onClose }: {
  kind: "snooze" | "reminder";
  rect: DOMRect;
  entry: InboxEntry;
  reminder: ReturnType<typeof useInboxReminder>;
  onSnooze: (until: string) => void;
  onClose: () => void;
}) {
  if (kind === "snooze") return <SnoozeMenu anchorRect={rect} onSnooze={onSnooze} onClose={onClose} />;
  const existing = reminder.existing;
  return (
    <SnoozeMenu
      anchorRect={rect}
      title="Remind if no reply by"
      note="Cleared when someone comments on this conversation (seen at the next sync). Nothing is posted."
      confirmLabel="Remind at selected time"
      extraAction={
        existing
          ? {
              label: "Cancel the reminder",
              onSelect: () => {
                onClose();
                reminder.cancel(existing);
              },
            }
          : undefined
      }
      onSnooze={(until) => {
        onClose();
        reminder.set(entry, until);
      }}
      onClose={onClose}
    />
  );
}
