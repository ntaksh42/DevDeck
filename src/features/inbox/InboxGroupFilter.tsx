import { useRef } from "react";
import { nextSegmentIndex, SEGMENT_GROUP, segmentClass } from "@/components/segmentedFilter";
import type { InboxGroup } from "./inboxPresentation";

const OPTIONS = [
  { value: "all", label: "All" },
  { value: "mentions", label: "Mentions" },
  { value: "replies", label: "Replies" },
  { value: "assigned", label: "Assigned" },
  { value: "waiting", label: "Waiting" },
] as const;

/** What kind of item to list, with counts, in the pane's dock tab strip. */
export function InboxGroupFilter({ value, counts, onChange, onFocusList }: {
  value: InboxGroup;
  counts: Record<InboxGroup, number>;
  onChange: (value: InboxGroup) => void;
  onFocusList: () => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // Reminders are rare: their button takes the narrow strip's room only when there is one to show.
  const options = OPTIONS.filter((option) => option.value !== "waiting" || counts.waiting > 0 || value === "waiting");

  return (
    <div role="radiogroup" aria-label="Inbox comments" className={SEGMENT_GROUP}>
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(element) => { buttons.current[index] = element; }}
          type="button"
          role="radio"
          aria-label={option.label}
          aria-checked={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === "Enter" || event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onFocusList();
              return;
            }
            const next = nextSegmentIndex(event.key, index, options.length);
            if (next === null) return;
            event.preventDefault();
            event.stopPropagation();
            onChange(options[next].value);
            buttons.current[next]?.focus();
          }}
          className={segmentClass(value === option.value)}
        >
          {option.label} <span className="tabular-nums">{counts[option.value]}</span>
        </button>
      ))}
    </div>
  );
}
