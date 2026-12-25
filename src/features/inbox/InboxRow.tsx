import { memo, useCallback, type RefObject } from "react";
import { Check, ExternalLink, MessageSquare } from "lucide-react";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { openExternalUrl } from "@/lib/openExternal";
import { gridRowStateClass } from "@/lib/gridRowState";
import { VERDICTS } from "./InboxInsightPanel";
import {
  formatSnoozeUntil,
  inboxKindLabel,
  inboxKindClass,
  inboxLocationLabel,
  inboxRowSubject,
  type InboxEntry,
  type InboxTab,
} from "./inboxPresentation";

export const INBOX_ROW_HEIGHT = 48;

/**
 * Compact two-line row: title + badges on line 1, location + comment preview on line 2.
 * Memoized so that moving the selection only renders the two rows it touches;
 * `onSelect` / `onOpen` must be stable.
 */
export const InboxRow = memo(function InboxRow({
  item, tab, rowIndex, rowRefs, selected, checked, domId, onSelect, onOpen,
}: {
  item: InboxEntry;
  tab: InboxTab;
  rowIndex: number;
  rowRefs: RefObject<(HTMLDivElement | null)[]>;
  selected: boolean;
  /** Marked with X / Shift+↑↓ for a bulk Done / Snooze. */
  checked: boolean;
  domId: string;
  onSelect: (index: number) => void;
  onOpen: (item: InboxEntry) => void;
  /** Changes every minute, so the relative time stays current. */
  minuteTick: number;
}) {
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      rowRefs.current[rowIndex] = element;
    },
    [rowRefs, rowIndex],
  );
  const timeLabel =
    tab === "snoozed"
      ? formatSnoozeUntil(item.snoozedUntil)
      : tab === "done" && item.doneAt
        ? formatRelativeDate(item.doneAt)
        : formatRelativeDate(item.detectedAt);
  const timeTitle = formatDate(
    tab === "snoozed" && item.snoozedUntil
      ? item.snoozedUntil
      : tab === "done" && item.doneAt
        ? item.doneAt
        : item.detectedAt,
  );

  const subjectPlace = item.repositoryName || item.projectName;
  const location = inboxLocationLabel(item);
  const verdict = item.insight?.status === "ready" && item.insight.verdict ? VERDICTS[item.insight.verdict] : undefined;

  return (
    <div
      ref={ref}
      id={domId}
      role="option"
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      onClick={() => onSelect(rowIndex)}
      onDoubleClick={() => onOpen(item)}
      style={{ height: INBOX_ROW_HEIGHT }}
      className={`group flex cursor-pointer select-none flex-col justify-center gap-0.5 border-b border-border px-2.5 py-1 text-sm outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${gridRowStateClass({ selected, inMultiSelection: checked })}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        {checked ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-label="Marked" /> : null}
        <span className={`shrink-0 text-2xs font-semibold ${inboxKindClass(item.kind)}`}>
          {inboxKindLabel(item.kind)}
        </span>
        <span
          className="min-w-0 flex-1 truncate font-medium text-foreground"
          title={subjectPlace ? `${subjectPlace} · ${item.title}` : item.title}
        >
          {inboxRowSubject(item)}
        </span>
        {verdict ? (
          <span
            className={`shrink-0 rounded border px-1 text-2xs font-semibold leading-4 ${verdict.rowClassName}`}
            title="Verdict by Claude"
          >
            {verdict.label}
          </span>
        ) : item.insight?.status === "pending" ? (
          <span
            className="shrink-0 rounded border border-border bg-muted px-1 text-3xs text-muted-foreground"
            title="Claude is analyzing this item"
          >
            Analyzing…
          </span>
        ) : item.insight?.status === "failed" ? (
          <span
            className="shrink-0 rounded border border-warning/40 bg-warning/10 px-1 text-3xs text-warning"
            title={item.insight.error ?? "Claude analysis failed"}
          >
            Note failed
          </span>
        ) : null}
        {item.hitCount > 1 ? (
          <span
            className="inline-flex shrink-0 items-center gap-0.5 text-2xs font-medium tabular-nums text-muted-foreground"
            title={`${item.hitCount} comments waiting in this conversation`}
          >
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
            {item.hitCount}
          </span>
        ) : null}
        {item.webUrl ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Open in Azure DevOps"
            title="Open in Azure DevOps (O / Ctrl+Enter)"
            onClick={(event) => {
              event.stopPropagation();
              void openExternalUrl(item.webUrl as string);
            }}
            className={`shrink-0 rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground ${
              selected ? "visible" : "invisible group-hover:visible"
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
        <span className="shrink-0 text-right text-2xs text-muted-foreground tabular-nums" title={timeTitle}>
          {timeLabel}
        </span>
      </div>
      <div className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
        {location ? (
          <span className="shrink-0 whitespace-nowrap font-mono text-2xs" title={item.filePath ?? undefined}>
            {location}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate text-foreground/80" title={item.snippet ?? undefined}>
          {item.author ? `${item.author}: ` : ""}
          {item.snippet ?? item.title}
        </span>
      </div>
    </div>
  );
});
