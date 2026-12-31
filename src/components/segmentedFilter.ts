/**
 * Joined buttons of which one is chosen, filled in the primary color: the one look for
 * switching a filter, a layout or a setting.
 */
export const SEGMENT_GROUP = "flex shrink-0 items-center overflow-hidden rounded border border-border";

const SIZE = {
  /** A pane's tab band. */
  sm: "px-2 text-2xs leading-4",
  /** A toolbar row, as tall as its h-7 buttons with the group's border. */
  md: "inline-flex h-[calc(1.75rem-2px)] items-center gap-1 px-2 text-xs",
  /** Settings. */
  lg: "inline-flex h-8 items-center gap-1.5 px-3 text-sm",
};

export function segmentClass(active: boolean, size: keyof typeof SIZE = "sm"): string {
  return `whitespace-nowrap border-l border-border first:border-l-0 focus:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50 ${SIZE[size]} ${
    active
      ? "bg-primary font-semibold text-primary-foreground focus-visible:ring-2 focus-visible:ring-primary-foreground"
      : "bg-card text-muted-foreground hover:bg-secondary focus-visible:ring-1 focus-visible:ring-ring"
  }`;
}

/** Index after an arrow / Home / End key in a segment group, or null for any other key. */
export function nextSegmentIndex(key: string, index: number, length: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index + length - 1) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}
