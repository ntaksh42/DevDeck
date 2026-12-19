import type { KeyboardEvent, RefObject } from "react";
import { MessageSquare, Search, X } from "lucide-react";
import { CHANGE_KINDS, COMMENT_FILTERS, type CommentFilter, type FileFilter } from "./fileFilter";

const chip =
  "inline-flex h-6 items-center rounded border px-1.5 text-2xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

/**
 * Filters above the file list: path text (/ focuses it), change kinds and
 * "only files with comments". Escape in the box clears it, a second Escape
 * (or Enter, which also opens the first match) hands focus back to the review.
 */
export function PrDiffFilterBar({
  filter,
  onChange,
  inputRef,
  shown,
  total,
  onSubmit,
  onLeave,
  compact = false,
}: {
  filter: FileFilter;
  onChange: (filter: FileFilter) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  shown: number;
  total: number;
  onSubmit: () => void;
  onLeave: () => void;
  /** Narrow list: the comments chip shows only its icon. */
  compact?: boolean;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (filter.query) onChange({ ...filter, query: "" });
      else onLeave();
    } else if (event.key === "Enter" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      onSubmit();
    }
  }

  function toggleKind(letter: string) {
    const kinds = new Set(filter.kinds);
    if (kinds.has(letter)) kinds.delete(letter);
    else kinds.add(letter);
    onChange({ ...filter, kinds });
  }

  return (
    <div className="space-y-1.5 border-b border-border p-2">
      <div className="flex h-7 items-center gap-1.5 rounded-md border border-input bg-field px-2 focus-within:outline focus-within:outline-2 focus-within:outline-ring">
        <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          aria-label="Filter files by path"
          placeholder="Filter files  /"
          value={filter.query}
          onChange={(event) => onChange({ ...filter, query: event.target.value })}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none"
        />
        {filter.query ? (
          <button
            type="button"
            aria-label="Clear file filter"
            onClick={() => onChange({ ...filter, query: "" })}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <div role="group" aria-label="Filter by change type" className="flex gap-1">
          {CHANGE_KINDS.map((kind) => (
            <button
              key={kind.letter}
              type="button"
              aria-pressed={filter.kinds.has(kind.letter)}
              aria-label={`Only ${kind.label.toLowerCase()} files`}
              title={`Only ${kind.label.toLowerCase()} files`}
              onClick={() => toggleKind(kind.letter)}
              className={`${chip} w-6 justify-center ${
                filter.kinds.has(kind.letter) ? "border-primary bg-primary/15 text-link" : "border-input bg-field text-muted-foreground"
              }`}
            >
              {kind.letter}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={filter.withComments}
          aria-label="Only files with comments"
          title="Only files with comments the comment filter shows"
          onClick={() => onChange({ ...filter, withComments: !filter.withComments })}
          className={`${chip} gap-1 ${
            filter.withComments ? "border-primary bg-primary/15 text-link" : "border-input bg-field text-muted-foreground"
          }`}
        >
          <MessageSquare className="h-3 w-3" aria-hidden="true" />
          {compact ? null : <span className="font-normal">Comments</span>}
        </button>
        <span className="ml-auto whitespace-nowrap pl-1 text-2xs tabular-nums text-muted-foreground">
          {shown === total ? "" : `${shown} / `}
          {total} {total === 1 ? "file" : "files"}
        </span>
      </div>
    </div>
  );
}

export function CommentFilterSelect({
  value,
  onChange,
}: {
  value: CommentFilter;
  onChange: (value: CommentFilter) => void;
}) {
  return (
    <label className="flex items-center gap-1.5 text-sm">
      <span className="text-muted-foreground">Comments</span>
      <select
        aria-label="Comment filter"
        value={value}
        onChange={(event) => onChange(event.target.value as CommentFilter)}
        className="h-7 rounded-md border border-input bg-field px-1.5 text-sm"
      >
        {COMMENT_FILTERS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
