import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { readStoredJson, writeStoredJson } from "@/lib/storage";

// PR preview sections persist their collapsed state under a key that is separate
// from the work item preview (`wiPreviewCollapsedSections`) so the two views
// never share or clobber each other's expanded/collapsed layout.
const PR_PREVIEW_COLLAPSED_SECTIONS_STORAGE_KEY =
  "azdodeck:view:prPreviewCollapsedSections:v1";

function loadCollapsedSections(): Set<string> {
  return readStoredJson(
    PR_PREVIEW_COLLAPSED_SECTIONS_STORAGE_KEY,
    (raw) =>
      Array.isArray(raw)
        ? new Set(raw.filter((value): value is string => typeof value === "string"))
        : undefined,
    new Set(),
  );
}

function storeCollapsedSections(collapsed: Set<string>) {
  writeStoredJson(PR_PREVIEW_COLLAPSED_SECTIONS_STORAGE_KEY, [...collapsed]);
}

// Banded, collapsible section header for the PR preview. Mirrors the work item
// preview's PreviewSection (light blue band + rotating chevron + sticky header) so
// Description / Work Items / Reviewers / Comments / System events read as one
// consistent stack. `headerAction` renders inside the band on the right (used
// for the Description edit pencil). Unlike the WIT version, the header is fully
// keyboard operable and stops its own navigation keys from reaching the grid.
export function PrPreviewSection({
  children,
  className = "",
  collapseId,
  defaultCollapsed = false,
  headerAction,
  pinned,
  title,
}: {
  children: ReactNode;
  className?: string;
  collapseId?: string;
  defaultCollapsed?: boolean;
  headerAction?: ReactNode;
  pinned?: ReactNode;
  title: string;
}) {
  const [collapsed, setCollapsed] = useState(() => {
    if (!collapseId) return defaultCollapsed;
    const stored = loadCollapsedSections();
    return defaultCollapsed ? !stored.has(`!${collapseId}`) : stored.has(collapseId);
  });

  function toggleCollapsed() {
    if (!collapseId) return;
    setCollapsed((current) => {
      const next = !current;
      const stored = loadCollapsedSections();
      if (defaultCollapsed) {
        if (next) stored.delete(`!${collapseId}`);
        else stored.add(`!${collapseId}`);
      } else {
        if (next) stored.add(collapseId);
        else stored.delete(collapseId);
      }
      storeCollapsedSections(stored);
      return next;
    });
  }

  // Keep toggle keys from bubbling to the preview grid behind the section so row
  // navigation doesn't also react while the header is focused. (Space/Enter
  // already activate the button; we only need to stop propagation, and stop the
  // arrow keys the grid listens to.)
  function handleHeaderKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Enter" || event.key === " ") {
      event.stopPropagation();
    } else if (event.key.startsWith("Arrow")) {
      event.stopPropagation();
    }
  }

  return (
    <section className={`mt-1.5 min-w-0 ${className}`}>
      <div data-section-header className="sticky top-0 z-10 mb-0.5 bg-card/95 pt-0.5 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-x-1 border-b border-l-4 border-border border-l-primary bg-card">
          {collapseId ? (
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={toggleCollapsed}
              onKeyDown={handleHeaderKeyDown}
              className="flex min-w-fit flex-1 items-center gap-1 rounded px-1.5 py-0.5 text-left hover:bg-info/20 focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <ChevronRight
                className={`h-3 w-3 shrink-0 text-info transition-transform ${
                  collapsed ? "" : "rotate-90"
                }`}
                aria-hidden="true"
              />
              <h3 className="whitespace-nowrap text-sm font-semibold leading-5 text-foreground">
                {title}
              </h3>
            </button>
          ) : (
            <h3 className="min-w-0 flex-1 truncate px-1.5 py-0.5 text-sm font-semibold leading-5 text-foreground">
              {title}
            </h3>
          )}
          {headerAction ? <div className="ml-auto min-w-0 pr-1">{headerAction}</div> : null}
        </div>
      </div>
      {pinned}
      {collapsed ? null : children}
    </section>
  );
}
