import { useEffect, useRef, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import type { PrReviewer } from "@/lib/azdoCommands";
import { VOTE_ICONS, VOTE_TEXT_CLASSES, voteTone, type VoteTone } from "../voteVisual";

const TONES: { tone: VoteTone; label: string }[] = [
  { tone: "approved", label: "approved" },
  { tone: "suggestions", label: "approved with suggestions" },
  { tone: "waiting", label: "waiting for author" },
  { tone: "rejected", label: "rejected" },
  { tone: "none", label: "no vote" },
];

/** How many reviewers gave each vote; opens the list of who voted what (Y). */
export function PrDiffVotes({ reviewers, open, onOpenChange, onReturnFocus }: {
  reviewers: PrReviewer[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReturnFocus: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const shown = open && reviewers.length > 0;

  useEffect(() => {
    if (!shown) return;
    listRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [shown, onOpenChange]);

  if (reviewers.length === 0) return null;

  function onKeyDown(event: KeyboardEvent) {
    // Go to file and the like still work; what they focus closes the list.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // The arrows scroll the list; no other key reaches the diff behind it.
    event.stopPropagation();
    if (!["Escape", "Tab", "Enter", "y", "Y"].includes(event.key)) return;
    event.preventDefault();
    if (event.repeat) return;
    onOpenChange(false);
    onReturnFocus();
  }

  const counts = TONES.map(({ tone, label }) => ({ tone, label, count: reviewers.filter((person) => voteTone(person.vote) === tone).length }))
    .filter(({ count }) => count > 0);
  const summary = counts.map(({ count, label }) => `${count} ${label}`).join(", ");
  const people = [...reviewers].sort((a, b) => Number(b.isRequired) - Number(a.isRequired));
  return (
    <div
      ref={rootRef}
      className="relative shrink-0"
      onBlur={(event) => {
        if (shown && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onOpenChange(false);
      }}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-label={`Votes: ${summary}`}
        title={`${summary} (Y)`}
        onClick={() => onOpenChange(!open)}
        className="inline-flex h-7 items-center gap-2 rounded-md px-2 text-sm tabular-nums hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {counts.map(({ tone, count }) => {
          const Icon = VOTE_ICONS[tone];
          return (
            <span key={tone} className="inline-flex items-center gap-0.5">
              <Icon className={`h-3.5 w-3.5 ${VOTE_TEXT_CLASSES[tone]}`} aria-hidden="true" />
              {count}
            </span>
          );
        })}
        <ChevronDown className="h-3.5 w-3.5 opacity-70 max-xl:hidden" aria-hidden="true" />
      </button>
      {shown ? (
        <div
          ref={listRef}
          role="dialog"
          aria-label="Reviewer votes"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="absolute right-0 top-full z-50 mt-1 max-h-80 w-80 overflow-y-auto rounded-md border border-border bg-popover p-1.5 text-xs text-popover-foreground shadow-lg outline-none"
        >
          <ul>
            {people.map((person) => {
              const tone = voteTone(person.vote);
              const Icon = VOTE_ICONS[tone];
              return (
                <li key={person.id} className="flex min-h-7 items-center gap-2 px-2">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${VOTE_TEXT_CLASSES[tone]}`} aria-hidden="true" />
                  <span className="min-w-0 truncate" title={person.displayName}>{person.displayName}{person.isMe ? " (you)" : ""}</span>
                  {person.isRequired ? <span className="shrink-0 text-muted-foreground">Required</span> : null}
                  <span className={`ml-auto shrink-0 ${VOTE_TEXT_CLASSES[tone]}`}>{person.voteLabel}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
