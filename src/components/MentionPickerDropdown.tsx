import type { MentionCandidate } from "@/lib/azdoCommands";
import { FloatingOverlay } from "./FloatingOverlay";
import { HighlightedText } from "./HighlightedText";
import { UserAvatar } from "./UserAvatar";

function scrollOptionIntoView(element: HTMLButtonElement | null) {
  element?.scrollIntoView?.({ block: "nearest" });
}

/**
 * Presentational @mention option list floated above (or below, when room is
 * short) the textarea it is nested in, outside clipping preview panes.
 */
export function MentionPickerDropdown({
  options,
  activeIndex,
  query,
  errorMessage,
  onSelect,
}: {
  options: MentionCandidate[];
  activeIndex: number;
  query: string;
  errorMessage: string | null;
  onSelect: (candidate: MentionCandidate) => void;
}) {
  if (options.length > 0) {
    return (
      <FloatingOverlay className="rounded-md border border-border bg-popover py-1 shadow-lg">
        {options.map((candidate, index) => (
          <button
            key={candidate.id}
            type="button"
            ref={index === activeIndex ? scrollOptionIntoView : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelect(candidate)}
            className={`flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left text-sm ${
              index === activeIndex ? "bg-secondary" : "hover:bg-muted"
            }`}
          >
            <UserAvatar name={candidate.displayName} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">
                <HighlightedText text={candidate.displayName} query={query} />
              </span>
              {candidate.uniqueName ? (
                <span className="truncate text-xs text-muted-foreground">
                  <HighlightedText text={candidate.uniqueName} query={query} />
                </span>
              ) : null}
            </span>
          </button>
        ))}
      </FloatingOverlay>
    );
  }
  if (errorMessage) {
    return (
      <FloatingOverlay className="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1 text-2xs text-destructive shadow-lg">
        Search failed: {errorMessage}
      </FloatingOverlay>
    );
  }
  return null;
}
