import type { KeyboardEvent } from "react";
import { focusPrimaryPreview, openPrComments } from "@/lib/utils";
import type { CommentStatusFilter, PrCommentFilterState } from "./usePrCommentFilter";

const STATUS_OPTIONS: { value: CommentStatusFilter; label: string }[] = [
  { value: "active", label: "Unresolved" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
];

/** Focuses the comment filter of the visible PR preview (`F`). */
export function focusPrCommentFilter(): boolean {
  if (openPrComments(focusPrCommentFilter)) return true;
  const toolbar = [...document.querySelectorAll<HTMLElement>("[data-pr-comment-filter='true']")]
    .find((element) => element.getClientRects().length > 0);
  // The selected status first, so Enter / Space never changes it by accident.
  const first = toolbar?.querySelector<HTMLElement>("[aria-pressed='true']") ?? toolbar?.querySelector<HTMLElement>("button");
  if (!first) return false;
  first.focus();
  return true;
}

/**
 * Status / "involves me" / author filter on the Comments heading row.
 * ←→ move between controls, Enter / Space toggle, Esc returns to the preview.
 */
export function PrCommentFilter({ state }: { state: PrCommentFilterState }) {
  const { filter, counts, authors } = state;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      focusPrimaryPreview();
      return;
    }
    if (event.key === "Enter" || event.key === " " || event.key.startsWith("Arrow")) event.stopPropagation();
    // ↑↓ still pick an author in the select; ←→ always move between controls.
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("button, select")];
    const index = controls.indexOf(target);
    const next = controls[(index + (event.key === "ArrowRight" ? 1 : -1) + controls.length) % controls.length];
    next?.focus();
  }

  const toggle = "rounded-full border px-2 py-px text-2xs font-medium focus:outline-none focus:ring-2 focus:ring-ring";
  return (
    <div
      role="toolbar"
      aria-label="Filter comments (F)"
      data-pr-comment-filter="true"
      onKeyDown={handleKeyDown}
      className="flex flex-wrap items-center gap-1"
    >
      <div className="inline-flex overflow-hidden rounded border border-input">
        {STATUS_OPTIONS.map((option) => {
          const pressed = filter.status === option.value;
          const count = option.value === "active" ? counts.active : option.value === "resolved" ? counts.resolved : null;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={pressed}
              onClick={() => state.setStatus(option.value)}
              className={`border-r border-input px-2 py-px text-2xs last:border-r-0 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${
                pressed ? "bg-primary font-semibold text-primary-foreground" : "bg-field text-muted-foreground hover:text-foreground"
              }`}
            >
              {option.label}
              {count !== null ? <span className="ml-1 tabular-nums">{count}</span> : null}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-pressed={filter.mine}
        onClick={() => state.setMine(!filter.mine)}
        title="Threads you wrote in or were mentioned in"
        className={`${toggle} ${filter.mine ? "border-info/50 bg-info/10 text-info" : "border-input bg-field text-muted-foreground hover:text-foreground"}`}
      >
        Involves me
      </button>
      {authors.length > 1 ? (
        <select
          aria-label="Author"
          value={filter.author ?? ""}
          onChange={(event) => state.setAuthor(event.target.value || null)}
          className={`${toggle} max-w-[10rem] ${filter.author ? "border-info/50 bg-info/10 text-info" : "border-input bg-field text-muted-foreground"}`}
        >
          <option value="">Author: all</option>
          {authors.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
