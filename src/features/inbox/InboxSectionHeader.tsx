import { memo } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { inboxSectionDef, type InboxSectionKey } from "./inboxGrouping";
import { INBOX_ROW_HEIGHT } from "./InboxRow";

/** Collapsible kind heading inside the Inbox list; shares the row height so virtualization stays exact. */
export const InboxSectionHeader = memo(function InboxSectionHeader({
  sectionKey,
  label,
  count,
  collapsed,
  preview,
  onToggle,
}: {
  sectionKey: InboxSectionKey;
  label: string;
  count: number;
  collapsed: boolean;
  preview: string;
  onToggle: (key: InboxSectionKey) => void;
}) {
  const section = inboxSectionDef(sectionKey);
  return (
    <div
      data-inbox-section={sectionKey}
      style={{ height: INBOX_ROW_HEIGHT }}
      className={`flex items-center border-b border-l-4 border-border bg-muted/60 ${section.barClass}`}
    >
      <button
        type="button"
        onClick={() => onToggle(sectionKey)}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          if (event.key === "ArrowLeft" && !collapsed) {
            event.preventDefault();
            event.stopPropagation();
            onToggle(sectionKey);
          } else if (event.key === "ArrowRight" && collapsed) {
            event.preventDefault();
            event.stopPropagation();
            onToggle(sectionKey);
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            onToggle(sectionKey);
          }
        }}
        aria-expanded={!collapsed}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-left text-xs font-semibold hover:bg-muted focus:outline-none focus:ring-1 focus:ring-inset focus:ring-ring"
      >
        {collapsed ? (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <span className={`shrink-0 whitespace-nowrap ${section.textClass}`}>{label}</span>{" "}
        <span className={`rounded-full px-1.5 text-2xs font-medium leading-4 tabular-nums ${section.badgeClass}`}>
          <span className="sr-only">(</span>{count}<span className="sr-only">)</span>
        </span>
        {collapsed && preview ? (
          <span aria-hidden="true" className="ml-2 min-w-0 truncate whitespace-nowrap font-normal text-muted-foreground">
            {preview}
          </span>
        ) : null}
      </button>
    </div>
  );
});
