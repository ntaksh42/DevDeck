import { memo, useCallback, type RefObject } from "react";
import { AlertTriangle, ExternalLink, GitBranch, GitPullRequest, ListChecks } from "lucide-react";
import type { NotificationRecord } from "@/lib/azdoCommands";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { openExternalUrl } from "@/lib/openExternal";
import { notificationCategory, notificationKindLabel } from "./notificationKinds";
import { notificationWebUrl } from "./notificationJump";

export const NOTIFICATION_ROW_HEIGHT = 44;

function CategoryIcon({ record }: { record: NotificationRecord }) {
  const category = notificationCategory(record.kind);
  if (category === "pr") {
    return (
      <GitPullRequest
        aria-hidden="true"
        data-testid="notification-category-icon"
        className="mt-1.5 h-3.5 w-3.5 shrink-0 text-info"
      />
    );
  }
  if (category === "workItem") {
    return (
      <ListChecks
        aria-hidden="true"
        data-testid="notification-category-icon"
        className="mt-1.5 h-3.5 w-3.5 shrink-0 text-success"
      />
    );
  }
  if (category === "pipeline") {
    const failed =
      record.kind === "pipelineWatchFinished" &&
      /fail|失敗/i.test(`${record.title} ${record.body ?? ""}`);
    return (
      <GitBranch
        aria-hidden="true"
        data-testid="notification-category-icon"
        className={`mt-1.5 h-3.5 w-3.5 shrink-0 ${failed ? "text-destructive" : "text-success"}`}
      />
    );
  }
  return (
    <AlertTriangle
      aria-hidden="true"
      data-testid="notification-category-icon"
      className="mt-1.5 h-3.5 w-3.5 shrink-0 text-warning"
    />
  );
}

/**
 * Memoized so that moving the selection only renders the two rows it touches;
 * `onSelect` / `onMarkRead` must be stable.
 */
export const NotificationRow = memo(function NotificationRow({
  record, rowIndex, rowRefs, selected, organizationLabel, onSelect, onMarkRead,
}: {
  record: NotificationRecord;
  rowIndex: number;
  rowRefs: RefObject<(HTMLDivElement | null)[]>;
  selected: boolean;
  organizationLabel?: string | null;
  onSelect: (index: number) => void;
  onMarkRead: (record: NotificationRecord) => void;
  /** Changes every minute, so the relative time stays current. */
  minuteTick: number;
}) {
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      rowRefs.current[rowIndex] = element;
    },
    [rowRefs, rowIndex],
  );
  const webUrl = notificationWebUrl(record);
  const detail = record.body?.split("\n")[0]?.trim() || "";
  const kindLabel = notificationKindLabel(record.kind);
  // Skip the English kind prefix on line 2 when the title already carries a
  // localized/explicit kind prefix (e.g. "レビュー依頼: ..." or "Review requested: ...").
  const titleHasPrefix = /^[^:：]{2,24}[:：]/.test(record.title) || record.title.toLowerCase().startsWith(kindLabel.toLowerCase());
  const subParts = [
    !titleHasPrefix || !detail ? kindLabel : null,
    organizationLabel || null,
    detail || null,
  ].filter(Boolean);

  return (
    <div
      ref={ref}
      tabIndex={selected ? 0 : -1}
      role="row"
      aria-selected={selected}
      onClick={() => onSelect(rowIndex)}
      className={`flex h-[44px] cursor-pointer select-none items-start gap-2 border-b border-border px-3 py-1 text-left outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${
        selected ? "bg-primary/10" : "hover:bg-muted/50"
      }`}
    >
      <span
        aria-hidden="true"
        className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${
          record.isRead ? "bg-transparent" : "bg-primary"
        }`}
      />
      <CategoryIcon record={record} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className={`min-w-0 truncate text-sm leading-5 ${record.isRead ? "font-normal text-foreground" : "font-semibold text-foreground"}`}
            title={record.title}
          >
            {record.title}
          </span>
          <span
            className="ml-auto shrink-0 text-2xs tabular-nums text-muted-foreground"
            title={formatDate(record.createdAt)}
          >
            {formatRelativeDate(record.createdAt)}
          </span>
        </div>
        <div className="truncate text-xs leading-4 text-muted-foreground">
          {subParts.join(" · ")}
        </div>
      </div>
      {webUrl ? (
        <button
          type="button"
          aria-label="Open in Azure DevOps"
          title="Open in Azure DevOps (Ctrl+Enter)"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            onMarkRead(record);
            void openExternalUrl(webUrl);
          }}
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : (
        <span className="shrink-0 rounded p-1" aria-hidden="true">
          <span className="block h-3.5 w-3.5" />
        </span>
      )}
    </div>
  );
});
