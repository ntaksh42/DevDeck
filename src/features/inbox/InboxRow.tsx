import { memo, useCallback, type RefObject } from "react";
import { Check, ChevronDown, ChevronRight, GitPullRequest, ListChecks, MessageSquare } from "lucide-react";
import { CommentAvatar } from "@/features/pull-requests/PrThreadCard";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { gridRowStateClass } from "@/lib/gridRowState";
import { InboxSnippet } from "./InboxSnippet";
import { VERDICTS } from "./InboxInsightPanel";
import {
  formatSnoozeUntil,
  inboxKindLabel,
  inboxKindClass,
  inboxRowSubject,
  isPullRequestItem,
  isWorkItemItem,
  type InboxEntry,
  type InboxTab,
} from "./inboxPresentation";

export const INBOX_ROW_HEIGHT = 38;

/**
 * Columns shared by the header and the rows, which are both size containers:
 * open mark, author, comment, pull request / work item, Claude's verdict,
 * comments waiting, time. A narrow list drops the verdict and count, then the subject.
 */
export const INBOX_COLUMNS =
  "grid w-full items-center gap-x-3 px-2.5 " +
  "grid-cols-[1rem_6.5rem_minmax(0,1fr)_4rem] " +
  "[@container(min-width:600px)]:grid-cols-[1rem_8rem_minmax(0,1fr)_minmax(0,32%)_4rem] " +
  "[@container(min-width:900px)]:grid-cols-[1rem_10rem_minmax(0,1fr)_minmax(0,30%)_4.5rem_2rem_5rem]";
export const INBOX_SUBJECT_CELL = "hidden [@container(min-width:600px)]:flex";
export const INBOX_EXTRA_CELL = "hidden [@container(min-width:900px)]:flex";

/** Kinds the comment itself does not make clear keep a visible label. */
const PLAIN_KINDS = ["pr_mention", "pr_reply", "wi_mention", "wi_reply"];

export type InboxRowHandlers = {
  rowRefs: RefObject<(HTMLDivElement | null)[]>;
  onSelect: (index: number) => void;
  /** The mark at the start of the row: opens it, or closes the open one. */
  onToggle: (index: number) => void;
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
 * One line: who wrote what, about which pull request or work item.
 * Memoized so that moving the selection only renders the two rows it touches;
 * the handlers must be stable.
 */
export const InboxRow = memo(function InboxRow({
  item, tab, rowIndex, rowRefs, selected, open, checked, domId, onSelect, onToggle,
}: InboxRowHandlers & {
  item: InboxEntry;
  tab: InboxTab;
  rowIndex: number;
  selected: boolean;
  /** Its details are shown below it. */
  open: boolean;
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
  const timeLabel = tab === "snoozed" ? formatSnoozeUntil(item.snoozedUntil) : formatRelativeDate(time ?? item.detectedAt);

  const place = item.repositoryName || item.projectName;
  const comment = item.snippet ?? item.title;
  const Mark = checked ? Check : open ? ChevronDown : ChevronRight;
  const kindClass = inboxKindClass(item.kind);
  const SubjectIcon = isPullRequestItem(item) ? GitPullRequest : isWorkItemItem(item) ? ListChecks : null;

  return (
    <div
      ref={ref}
      id={domId}
      role="option"
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      onClick={() => onSelect(rowIndex)}
      style={{ height: INBOX_ROW_HEIGHT }}
      className={`${INBOX_COLUMNS} cursor-pointer select-none border-b border-border text-xs outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${gridRowStateClass({ selected, inMultiSelection: checked })}`}
    >
      <span
        aria-hidden={checked ? undefined : true}
        title={open ? "Close (←)" : "Open (Enter)"}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(rowIndex);
        }}
        className="-m-1 rounded p-1 text-muted-foreground hover:text-foreground"
      >
        <Mark className={`h-4 w-4 ${checked ? "text-primary" : ""}`} aria-label={checked ? "Marked" : undefined} />
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <CommentAvatar name={item.author} />
        <span className="truncate font-medium text-foreground" title={item.author ?? undefined}>{item.author ?? "Unknown"}</span>
      </span>
      <span className={`truncate text-sm text-foreground ${open ? "font-semibold" : ""}`} title={comment}>
        <span className={PLAIN_KINDS.includes(item.kind) ? "sr-only" : `mr-1.5 text-2xs font-semibold ${kindClass}`}>
          {inboxKindLabel(item.kind)}{" "}
        </span>
        <InboxSnippet text={comment} />
      </span>
      <span
        className={`${INBOX_SUBJECT_CELL} min-w-0 items-center gap-1.5 text-muted-foreground`}
        title={place ? `${place} · ${item.title}` : item.title}
      >
        {SubjectIcon ? <SubjectIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
        <span className="truncate">{inboxRowSubject(item)}</span>
      </span>
      <span className={`${INBOX_EXTRA_CELL} min-w-0`}><InsightStatus item={item} /></span>
      <span className={`${INBOX_EXTRA_CELL} justify-end`}>
        {item.hitCount > 1 ? (
          <span
            className="inline-flex items-center gap-0.5 font-medium tabular-nums text-muted-foreground"
            title={`${item.hitCount} comments waiting in this conversation`}
          >
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
            {item.hitCount}
          </span>
        ) : null}
      </span>
      <span className="truncate text-right tabular-nums text-muted-foreground" title={formatDate(time ?? item.detectedAt)}>
        {timeLabel}
      </span>
    </div>
  );
});
