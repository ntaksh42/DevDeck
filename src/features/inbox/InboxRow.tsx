import { memo, useCallback, type RefObject } from "react";
import { Check, GitPullRequest, ListChecks, Workflow } from "lucide-react";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { gridRowStateClass } from "@/lib/gridRowState";
import { InboxSnippet } from "./InboxSnippet";
import { inboxColumns, type InboxLayout } from "./inboxColumns";
import { entryItems } from "./inboxGroups";
import { VERDICTS } from "./InboxInsightPanel";
import {
  formatSnoozeUntil,
  inboxKindLabel,
  inboxKindClass,
  inboxTypeLabel,
  isAssignmentItem,
  isPipelineItem,
  isWorkItemItem,
  type InboxEntry,
  type InboxTab,
} from "./inboxPresentation";

export const INBOX_ROW_HEIGHT = 28;

/** Kinds the comment itself does not make clear keep a visible label. */
const PLAIN_KINDS = ["pr_mention", "pr_reply", "wi_mention", "wi_reply"];
/** Kinds the open list names in a heading. */
const HEADED_KINDS = ["wi_assigned", "pr_review_request", "pipeline_failed"];

export type InboxRowHandlers = {
  rowRefs: RefObject<(HTMLDivElement | null)[]>;
  onSelect: (index: number) => void;
  /** Double click: the item itself, in DevDeck. */
  onOpen: (entry: InboxEntry) => void;
};

function InsightStatus({ item }: { item: InboxEntry }) {
  const verdict = item.insight?.status === "ready" && item.insight.verdict ? VERDICTS[item.insight.verdict] : undefined;
  if (verdict) {
    return <span className={`truncate font-semibold ${verdict.className}`} title="Verdict by Claude">{verdict.label}</span>;
  }
  if (item.insight?.status === "pending") {
    return <span className="truncate text-muted-foreground" title="Claude is analyzing this item">Analyzing…</span>;
  }
  if (item.insight?.status === "failed") {
    return <span className="truncate text-warning" title={item.insight.error ?? "Claude analysis failed"}>Note failed</span>;
  }
  return null;
}

/**
 * One line: what it is about (a pull request or a work item), and who wrote what there.
 * Memoized so that moving the selection only renders the two rows it touches;
 * the handlers must be stable.
 */
export const InboxRow = memo(function InboxRow({
  item, tab, layout, showNotes, rowIndex, rowRefs, selected, checked, domId, onSelect, onOpen,
}: InboxRowHandlers & {
  item: InboxEntry;
  tab: InboxTab;
  layout: InboxLayout;
  showNotes: boolean;
  rowIndex: number;
  selected: boolean;
  /** Marked with X / Shift+↑↓ for a bulk Done / Snooze. */
  checked: boolean;
  domId: string;
  /** Changes every minute, so the relative time stays current. */
  minuteTick: number;
}) {
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      rowRefs.current[rowIndex] = element;
    },
    [rowRefs, rowIndex],
  );
  const time = tab === "snoozed" ? item.snoozedUntil : tab === "done" ? item.doneAt : null;
  const newest = entryItems(item).reduce((latest, part) => (part.detectedAt > latest ? part.detectedAt : latest), item.detectedAt);
  const timeLabel = tab === "snoozed" ? formatSnoozeUntil(item.snoozedUntil) : formatRelativeDate(time ?? newest).replace(/ ago$|^just /, "");

  // An assignment folded into the row is not a comment.
  const waiting = item.also
    ? entryItems(item).filter((part) => !isAssignmentItem(part)).reduce((sum, part) => sum + part.hitCount, 0)
    : item.hitCount;

  const place = item.repositoryName || item.projectName;
  const isWorkItem = isWorkItemItem(item);
  const isPipeline = isPipelineItem(item);
  const comment = isPipeline ? `${item.title} ${item.snippet ?? ""}` : (item.snippet ?? item.title);
  const TypeIcon = isPipeline ? Workflow : isWorkItem ? ListChecks : GitPullRequest;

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
      className={`${inboxColumns(layout, showNotes)} cursor-pointer select-none border-b border-border text-xs outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${gridRowStateClass({ selected, inMultiSelection: checked })}`}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        {checked ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-label="Marked" />
        ) : (
          <TypeIcon
            className={`h-3.5 w-3.5 shrink-0 ${isPipeline ? "text-violet-700 dark:text-violet-300" : isWorkItem ? "text-emerald-700 dark:text-emerald-300" : "text-sky-700 dark:text-sky-300"}`}
            aria-hidden="true"
          />
        )}
        {inboxTypeLabel(item)}
      </span>
      <span className="truncate font-medium text-foreground" title={item.author ?? undefined}>{item.author ?? (isAssignmentItem(item) ? "—" : "Unknown")}</span>
      <span className="flex min-w-0 items-center gap-2">
        <span className={`truncate text-foreground ${selected ? "font-semibold" : ""}`} title={comment}>
          <span className={PLAIN_KINDS.includes(item.kind) || (tab === "open" && HEADED_KINDS.includes(item.kind)) ? "sr-only" : `mr-1.5 text-2xs font-semibold ${inboxKindClass(item.kind)}`}>
            {inboxKindLabel(item.kind)}{" "}
          </span>
          <InboxSnippet text={comment} />
        </span>
        {waiting > 1 ? (
          <span
            className="shrink-0 text-2xs tabular-nums text-muted-foreground"
            title={isPipeline ? `${waiting} failed runs waiting` : `${waiting} comments waiting ${item.also ? "here" : "in this conversation"}`}
          >
            {waiting}{tab === "open" ? " new" : ""}
          </span>
        ) : null}
      </span>
      <span className="truncate text-muted-foreground" title={[place, item.title].filter(Boolean).join(" · ")}>
        {isPipeline ? place : (
          <>
            <span className="tabular-nums">{isWorkItem ? "#" : "!"}{item.subjectId}</span>{" "}
            <span className={layout === "wide" ? "" : "sr-only"}>{item.title}</span>
          </>
        )}
      </span>
      {showNotes && layout !== "narrow" ? <span className="flex min-w-0"><InsightStatus item={item} /></span> : null}
      <span className="truncate text-right tabular-nums text-muted-foreground" title={formatDate(time ?? newest)}>
        {timeLabel}
      </span>
    </div>
  );
});
