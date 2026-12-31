import type { ReactNode } from "react";
import { ToggleButton } from "./PrDiffChrome";
import { PrDiffViewMenu } from "./PrDiffViewMenu";
import type { ReviewPrefs } from "./reviewPrefs";

/** View settings stay neutral: the filled Submit review is the header's one main action,
 * so this does not use the filled `segmentClass`. */
const segment = (on: boolean) =>
  `inline-flex h-6 items-center rounded px-2.5 text-sm ${
    on ? "bg-card font-semibold text-foreground shadow-sm ring-1 ring-muted-foreground/70" : "text-muted-foreground hover:text-foreground"
  }`;

/** The header's view settings and Viewed progress. */
export function PrDiffToolbar({
  prefs,
  setPref,
  asUnified = false,
  since,
  rangeSlot,
  closedCount,
  viewedCount,
  fileCount,
  actionError,
  toolsSlot,
}: {
  prefs: ReviewPrefs;
  setPref: <K extends keyof ReviewPrefs>(key: K, value: ReviewPrefs[K]) => void;
  /** Split is chosen, but the diff is too narrow for it. */
  asUnified?: boolean;
  since: { available: boolean; pressed: boolean; count: number; toggle: () => void };
  rangeSlot?: ReactNode;
  /** Closed (resolved) threads in the pull request. */
  closedCount: number;
  viewedCount: number;
  fileCount: number;
  actionError: string | null;
  toolsSlot?: ReactNode;
}) {
  const percent = fileCount ? Math.round((viewedCount / fileCount) * 100) : 0;
  return (
    <>
      {rangeSlot}
      {since.available ? (
        <ToggleButton pressed={since.pressed} onClick={since.toggle}>
          Since your last review · {since.count} {since.count === 1 ? "file" : "files"}
        </ToggleButton>
      ) : null}
      <div className="inline-flex shrink-0 items-center rounded-md border border-border bg-muted p-0.5" role="group" aria-label="Diff layout">
        <button type="button" aria-pressed={!prefs.split} className={segment(!prefs.split)} onClick={() => setPref("split", false)}>
          Unified
        </button>
        <button type="button" aria-pressed={prefs.split} title={asUnified ? "Shown as Unified while the diff is narrow. Choose Split to keep two halves." : undefined} className={segment(prefs.split)} onClick={() => setPref("split", true)}>
          Split
        </button>
      </div>
      <PrDiffViewMenu prefs={prefs} setPref={setPref} closedCount={closedCount} />
      {toolsSlot}
      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
        <span className="text-muted-foreground" title={`${viewedCount} of ${fileCount} files viewed`}>
          <strong className="font-semibold tabular-nums text-foreground">{viewedCount} / {fileCount}</strong>
        </span>
        <span
          role="progressbar"
          aria-label="Files viewed"
          aria-valuenow={viewedCount}
          aria-valuemin={0}
          aria-valuemax={fileCount}
          className="h-1.5 w-10 shrink-0 max-xl:hidden overflow-hidden rounded-full bg-input/70"
        >
          <span className="block h-full bg-success transition-[width]" style={{ width: `${percent}%` }} />
        </span>
      </div>
      {actionError ? <p className="order-last w-full truncate text-xs text-destructive">{actionError}</p> : null}
    </>
  );
}

/** Path text that, when too long, drops the start and keeps the file name in view. */
export function TailTruncate({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={`min-w-0 truncate [direction:rtl] text-left ${className}`} title={text}>
      {`\u200E${text}\u200E`}
    </span>
  );
}
