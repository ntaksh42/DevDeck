// Single source of truth for how a reviewer vote maps to a color tone, shared
// by the My Reviews grid badge, the review panel vote buttons, and the
// reviewer icon so the same vote never renders in different colors.

import { Check, Clock, Minus, X, type LucideIcon } from "lucide-react";

export type VoteTone = "approved" | "suggestions" | "waiting" | "rejected" | "none";

export function voteTone(vote: number): VoteTone {
  if (vote >= 10) return "approved";
  if (vote >= 5) return "suggestions";
  if (vote === -5) return "waiting";
  if (vote <= -10) return "rejected";
  return "none";
}

/** Filled badge classes (My Reviews grid). */
export const VOTE_BADGE_CLASSES: Record<VoteTone, string> = {
  approved: "border-success/30 bg-success/10 text-success",
  suggestions:
    "bg-teal-100 text-teal-800 border-teal-200 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-300",
  waiting: "border-warning/30 bg-warning/10 text-warning",
  rejected: "border-destructive/30 bg-destructive/10 text-destructive",
  none: "border-border bg-muted text-muted-foreground",
};

/** Active vote-button classes (review panel). */
export const VOTE_BUTTON_ACTIVE_CLASSES: Record<VoteTone, string> = {
  approved: "border-success/50 bg-success/15 text-success",
  suggestions:
    "border-teal-400 bg-teal-100 text-teal-800 dark:border-teal-700 dark:bg-teal-950 dark:text-teal-300",
  waiting: "border-warning/50 bg-warning/15 text-warning",
  rejected: "border-destructive/50 bg-destructive/15 text-destructive",
  none: "border-input bg-muted text-foreground",
};

/** One icon per vote, so a vote reads without its color (grid and PR header). */
export const VOTE_ICONS: Record<VoteTone, LucideIcon> = {
  approved: Check,
  suggestions: Check,
  waiting: Clock,
  rejected: X,
  none: Minus,
};

/** Vote icon color next to a reviewer's name (PR header). */
export const VOTE_TEXT_CLASSES: Record<VoteTone, string> = {
  approved: "text-success",
  suggestions: "text-teal-700 dark:text-teal-300",
  waiting: "text-warning",
  rejected: "text-destructive",
  none: "text-muted-foreground",
};
