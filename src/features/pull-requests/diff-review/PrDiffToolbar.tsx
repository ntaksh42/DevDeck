import type { ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { ToggleButton } from "./PrDiffChrome";
import { PrDiffViewMenu } from "./PrDiffViewMenu";
import type { ReviewPrefs } from "./reviewPrefs";

const kbd = "rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-muted-foreground";

/** View settings stay neutral: the filled Submit review is the header's one main action. */
const segment = (on: boolean) =>
  `inline-flex h-6 items-center rounded px-2.5 text-sm ${
    on ? "bg-card font-semibold text-foreground shadow-sm ring-1 ring-muted-foreground/70" : "text-muted-foreground hover:text-foreground"
  }`;

/** The header's view settings and Viewed progress. */
export function PrDiffToolbar({
  prefs,
  setPref,
  since,
  rangeSlot,
  closedCount,
  viewedCount,
  fileCount,
  actionError,
  prCommentsSlot,
  toolsSlot,
}: {
  prefs: ReviewPrefs;
  setPref: <K extends keyof ReviewPrefs>(key: K, value: ReviewPrefs[K]) => void;
  since: { available: boolean; pressed: boolean; count: number; toggle: () => void };
  rangeSlot?: ReactNode;
  /** Closed (resolved) threads in the pull request. */
  closedCount: number;
  viewedCount: number;
  fileCount: number;
  actionError: string | null;
  prCommentsSlot?: ReactNode;
  toolsSlot?: ReactNode;
}) {
  const closedShown = prefs.comments === "all" || prefs.comments === "resolved";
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
        <button type="button" aria-pressed={prefs.split} className={segment(prefs.split)} onClick={() => setPref("split", true)}>
          Split
        </button>
      </div>
      {closedCount > 0 ? (
        <button
          type="button"
          aria-pressed={closedShown}
          onClick={() => setPref("comments", closedShown ? "active" : "all")}
          className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-accent ${closedShown ? "text-foreground" : "text-muted-foreground"}`}
        >
          {closedShown ? <Eye className="h-3.5 w-3.5" aria-hidden="true" /> : <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>Show closed · {closedCount}</span>
          <kbd className={kbd}>Q</kbd>
        </button>
      ) : null}
      <PrDiffViewMenu prefs={prefs} setPref={setPref} />
      {prCommentsSlot}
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
          className="h-1.5 w-10 shrink-0 max-xl:hidden overflow-hidden rounded-full bg-input/40"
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
