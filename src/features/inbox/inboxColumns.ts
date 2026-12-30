/** How many columns the list has room for. */
export type InboxLayout = "narrow" | "normal" | "wide";

/** 0 before the first measurement (and in tests): treated as a normal list. */
export function inboxLayout(width: number): InboxLayout {
  if (width === 0) return "normal";
  return width < 500 ? "narrow" : width < 760 ? "normal" : "wide";
}

const GRID = "grid items-center gap-x-2.5 px-2.5 ";

/**
 * Type, author, comment, item, Claude's verdict, time; the header and the rows
 * share it. A list without notes from Claude and a narrow one leave out the
 * verdict, a wide one adds the item's title. The list sets `--inbox-when`: a
 * snooze date is longer than "12m".
 */
const WITH_NOTES: Record<InboxLayout, string> = {
  narrow: `${GRID}grid-cols-[4.75rem_5.5rem_minmax(0,1fr)_3.5rem_var(--inbox-when)]`,
  normal: `${GRID}grid-cols-[4.75rem_6.25rem_minmax(0,1fr)_3.75rem_4.75rem_var(--inbox-when)]`,
  wide: `${GRID}grid-cols-[4.75rem_9rem_minmax(0,1fr)_minmax(0,32%)_5rem_var(--inbox-when)]`,
};

const WITHOUT_NOTES: Record<InboxLayout, string> = {
  narrow: WITH_NOTES.narrow,
  normal: `${GRID}grid-cols-[4.75rem_6.25rem_minmax(0,1fr)_3.75rem_var(--inbox-when)]`,
  wide: `${GRID}grid-cols-[4.75rem_9rem_minmax(0,1fr)_minmax(0,32%)_var(--inbox-when)]`,
};

export function inboxColumns(layout: InboxLayout, showNotes: boolean): string {
  return (showNotes ? WITH_NOTES : WITHOUT_NOTES)[layout];
}
