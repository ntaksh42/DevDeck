/** How many columns the list has room for. */
export type InboxLayout = "narrow" | "normal" | "wide";

/** 0 before the first measurement (and in tests): treated as a normal list. */
export function inboxLayout(width: number): InboxLayout {
  if (width === 0) return "normal";
  return width < 500 ? "narrow" : width < 760 ? "normal" : "wide";
}

const GRID = "grid items-center gap-x-2 px-2.5 ";

/**
 * Type, author, comment, item, Claude's verdict, time; the header and the rows
 * share it. A narrow list leaves out the verdict; normal and wide show the item
 * title beside its number. The list sets `--inbox-when`: a snooze date is longer than "12m".
 */
export const INBOX_COLUMNS: Record<InboxLayout, string> = {
  narrow: `${GRID}grid-cols-[4.25rem_4.5rem_minmax(0,1fr)_3rem_var(--inbox-when)]`,
  normal: `${GRID}grid-cols-[4.5rem_5rem_minmax(0,1.6fr)_minmax(0,0.85fr)_4.1rem_var(--inbox-when)]`,
  wide: `${GRID}grid-cols-[4.5rem_6.5rem_minmax(0,1.4fr)_minmax(0,1fr)_4.5rem_var(--inbox-when)]`,
};
