import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, X } from "lucide-react";
import type { PrReviewer, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { isEditableTarget } from "@/lib/utils";
import { PrReviewerAdder, clickAddReviewer } from "../PrReviewerAdder";
import { usePrReviewerActions } from "../usePrReviewerActions";
import { VOTE_ICONS, VOTE_TEXT_CLASSES, voteTone, type VoteTone } from "../voteVisual";

const TONES: { tone: VoteTone; label: string }[] = [
  { tone: "approved", label: "approved" },
  { tone: "suggestions", label: "approved with suggestions" },
  { tone: "waiting", label: "waiting for author" },
  { tone: "rejected", label: "rejected" },
  { tone: "none", label: "no vote" },
];
const KBD = "rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-foreground";

/** How many reviewers gave each vote; opens the list of who voted what (Y), where reviewers are added and changed. */
export function PrDiffVotes({ pr, reviewers, open, onOpenChange, onReturnFocus }: {
  pr: ReviewPullRequestSummary;
  /** Undefined until they are loaded. */
  reviewers: PrReviewer[] | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReturnFocus: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The list shows an error itself while it is open.
  const actions = usePrReviewerActions(pr, () => listRef.current != null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const shown = open && reviewers != null;

  useEffect(() => {
    if (!shown) return;
    listRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [shown, onOpenChange]);

  if (!reviewers) return null;

  const people = [...reviewers].sort((a, b) => Number(b.isRequired) - Number(a.isRequired));
  const keyOf = (person: PrReviewer) => person.id ?? person.displayName;
  const activeIndex = Math.max(0, people.findIndex((person) => keyOf(person) === activeId));
  const active = people[activeIndex];
  // Keeps the choice on the person, not on the first row, when a change reorders the list.
  if (shown && active && keyOf(active) !== activeId) setActiveId(keyOf(active));
  // The buttons are disabled during a change and would drop the focus out of the list.
  const focusList = () => listRef.current?.focus();
  const toggleRequired = (person: PrReviewer | undefined) => {
    if (!person?.id || !actions.canSetRequired || actions.busy) return;
    focusList();
    actions.toggleRequired(person);
  };
  const remove = (person: PrReviewer | undefined) => {
    if (!person?.id || actions.busy) return;
    focusList();
    actions.removeReviewer(person);
  };

  function onKeyDown(event: KeyboardEvent) {
    // Go to file and the like still work; what they focus closes the list.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // No other key reaches the diff behind the list.
    event.stopPropagation();
    if (isEditableTarget(event.target) || event.key === "Tab") return;
    if (event.key === "Enter" && (event.target as HTMLElement).closest("button")) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = people[Math.min(people.length - 1, Math.max(0, activeIndex + (event.key === "ArrowDown" ? 1 : -1)))];
      if (!next) return;
      setActiveId(keyOf(next));
      listRef.current?.querySelectorAll("li")[people.indexOf(next)]?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    const run = {
      escape: close, enter: close, y: close,
      q: () => toggleRequired(active),
      delete: () => remove(active),
      "+": () => { if (rootRef.current) clickAddReviewer(rootRef.current); },
    }[event.key.toLowerCase()];
    if (!run) return;
    event.preventDefault();
    if (!event.repeat) run();
  }
  function close() {
    onOpenChange(false);
    onReturnFocus();
  }

  const counts = TONES.map(({ tone, label }) => ({ tone, label, count: people.filter((person) => voteTone(person.vote) === tone).length }))
    .filter(({ count }) => count > 0);
  const summary = counts.map(({ count, label }) => `${count} ${label}`).join(", ") || "no reviewers";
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
        {counts.length === 0 ? <span className="text-muted-foreground">No reviewers</span> : null}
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
          className="absolute right-0 top-full z-50 mt-1 max-h-96 w-96 overflow-y-auto rounded-md border border-border bg-popover p-1.5 text-xs text-popover-foreground shadow-lg outline-none"
        >
          <ul>
            {people.map((person, index) => {
              const tone = voteTone(person.vote);
              const Icon = VOTE_ICONS[tone];
              const on = index === activeIndex;
              return (
                <li
                  key={keyOf(person)}
                  aria-current={on || undefined}
                  onMouseDown={() => setActiveId(keyOf(person))}
                  className={`group flex min-h-7 items-center gap-2 rounded px-2 ${on ? "bg-primary/10" : ""}`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${VOTE_TEXT_CLASSES[tone]}`} aria-hidden="true" />
                  <span className="min-w-0 truncate" title={person.displayName}>{person.displayName}{person.isMe ? " (you)" : ""}</span>
                  {person.id && actions.canSetRequired ? (
                    <button
                      type="button" tabIndex={-1} disabled={actions.busy} onClick={() => toggleRequired(person)}
                      title={person.isRequired ? "Make optional (Q)" : "Make required (Q)"}
                      aria-label={`${person.isRequired ? "Make optional" : "Make required"}: ${person.displayName}`}
                      className={`shrink-0 rounded px-1 text-muted-foreground hover:bg-accent hover:text-foreground ${person.isRequired || on ? "" : "opacity-0 group-hover:opacity-100"}`}
                    >
                      {person.isRequired ? "Required" : "Optional"}
                    </button>
                  ) : person.isRequired ? <span className="shrink-0 text-muted-foreground">Required</span> : null}
                  <span className={`ml-auto shrink-0 ${VOTE_TEXT_CLASSES[tone]}`}>{person.voteLabel}</span>
                  {person.id ? (
                    <button
                      type="button" tabIndex={-1} disabled={actions.busy} onClick={() => remove(person)}
                      title="Remove reviewer (Del)" aria-label={`Remove reviewer ${person.displayName}`}
                      className={`shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-destructive ${on ? "" : "opacity-0 group-hover:opacity-100"}`}
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 border-t border-border px-1 pt-1.5">
            <PrReviewerAdder
              organizationId={pr.organizationId}
              existingReviewerIds={new Set(people.flatMap((person) => (person.id ? [person.id] : [])))}
              canAddMe={!people.some((person) => person.isMe)}
              busy={actions.busy}
              onAdd={(request) => { focusList(); actions.addReviewer(request); }}
              onReturnFocus={focusList}
            />
            {people.length > 0 ? (
              <span className="ml-auto text-2xs text-muted-foreground">
                {actions.canSetRequired ? <><kbd className={KBD}>Q</kbd> Required / optional · </> : null}<kbd className={KBD}>Del</kbd> Remove
              </span>
            ) : null}
          </div>
          {actions.error ? <p role="alert" className="px-1 pt-1 text-destructive">{actions.error}</p> : null}
        </div>
      ) : null}
      {actions.removalDialogProps ? (
        // Its keys must not reach the diff.
        <div onKeyDown={(event) => event.stopPropagation()}><ConfirmDialog {...actions.removalDialogProps} /></div>
      ) : null}
    </div>
  );
}
