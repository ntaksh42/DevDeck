import { useRef, type KeyboardEvent, type RefObject } from "react";
import { ListFilter, Search, X } from "lucide-react";
import { CHANGE_KINDS, COMMENT_FILTERS, type CommentFilter, type FileFilter } from "./fileFilter";

const chip =
  "inline-flex h-6 items-center rounded border px-1.5 text-2xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

/**
 * Filters above the file list: path text (/ focuses it), review status, change kinds and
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
}: {
  filter: FileFilter;
  onChange: (filter: FileFilter) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  shown: number;
  total: number;
  onSubmit: () => void;
  onLeave: () => void;
}) {
  const popup = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const count = filter.kinds.size + Number(filter.withComments);
  function openFilters() {
    const dialog = popup.current!;
    const rect = trigger.current!.getBoundingClientRect();
    dialog.style.left = Math.max(0, Math.min(rect.left, window.innerWidth - 260)) + "px";
    dialog.style.top = Math.max(0, Math.min(rect.bottom + 4, window.innerHeight - 340)) + "px";
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }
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
      <div className="flex flex-wrap items-center gap-1">
        <button ref={trigger} type="button" aria-haspopup="dialog" onClick={openFilters}
          className={`${chip} gap-1 border-input bg-field hover:bg-accent`}>
          <ListFilter size={14} /> Filters{count ? ` (${count})` : ""}
        </button>
        {filter.status !== "All" && (
          <button type="button" className={`${chip} gap-1 border-primary/40 bg-primary/10 text-link`}
            onClick={() => { onChange({ ...filter, status: "All" }); trigger.current?.focus(); }}>
            {filter.status} <X size={12} />
          </button>
        )}
        <dialog ref={popup} aria-label="File filters" onClose={() => trigger.current?.focus()}
          className="fixed m-0 max-h-[90vh] w-64 rounded-lg border border-border bg-card p-0 text-sm text-foreground shadow-lg backdrop:bg-transparent"
          onClick={(event) => { if (event.target === event.currentTarget) popup.current?.close(); }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") {
              event.preventDefault();
              popup.current?.close();
              return;
            }
            if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
              event.preventDefault();
              event.target.click();
            }
            if (!event.key.startsWith("Arrow")) return;
            event.preventDefault();
            const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button,input"));
            const step = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : -1;
            controls[(controls.indexOf(event.target as HTMLElement) + step + controls.length) % controls.length].focus();
          }}>
          <div className="space-y-2 p-3">
            <div className="font-semibold">Review status</div>
            <div role="group" aria-label="Review status" className="flex">
              {(["All", "Unviewed", "Viewed"] as const).map((status) => (
                <button key={status} type="button" aria-pressed={filter.status === status}
                  className={`${chip} flex-1 justify-center border-input aria-pressed:bg-primary aria-pressed:text-primary-foreground`}
                  onClick={() => onChange({ ...filter, status })}>{status}</button>
              ))}
            </div>
            <div className="border-t border-border pt-2 font-semibold">Change type</div>
            {CHANGE_KINDS.map(({ letter, label }) => (
              <label key={letter} className="flex items-center gap-2">
                <input type="checkbox" checked={filter.kinds.has(letter)} onChange={() => toggleKind(letter)} />
                {label}
              </label>
            ))}
            <label className="flex items-center gap-2 border-y border-border py-2">
              <input type="checkbox" checked={filter.withComments}
                onChange={() => onChange({ ...filter, withComments: !filter.withComments })} />
              With comments
            </label>
            <div className="flex justify-between">
              <button type="button" className={chip}
                onClick={() => onChange({ ...filter, status: "All", kinds: new Set(), withComments: false })}>Reset</button>
              <button type="button" className={`${chip} bg-primary text-primary-foreground`}
                onClick={() => popup.current?.close()}>Done</button>
            </div>
          </div>
        </dialog>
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
    <select
      aria-label="Comment filter"
      title="Comments shown in the diff"
      value={value}
      onChange={(event) => onChange(event.target.value as CommentFilter)}
      className="h-7 max-xl:w-32 rounded-md border border-input bg-field px-1.5 text-sm"
    >
      {COMMENT_FILTERS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
