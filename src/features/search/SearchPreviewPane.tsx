import { PreviewEmptyState } from "@/components/StateDisplay";
import { useRef } from "react";
import { Copy, ExternalLink, Maximize2 } from "lucide-react";
import { useScrollToStart } from "@/lib/useScrollToStart";
import { formatDate } from "@/lib/utils";
import type { SearchResultItem } from "./searchTypes";

export function SearchPreviewPane({
  item,
  onOpen,
  onOpenExternal,
  onCopyUrl,
}: {
  item: SearchResultItem | null;
  onOpen: (item: SearchResultItem) => void;
  onOpenExternal: (item: SearchResultItem) => void;
  onCopyUrl: (item: SearchResultItem) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useScrollToStart(scrollRef, item?.key ?? null);
  return (
    <div
      ref={scrollRef}
      data-primary-preview="true"
      className="hidden min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border border-border bg-card p-4 shadow-[0_1px_3px_hsl(220_30%_20%/0.10),0_4px_12px_hsl(220_30%_20%/0.06)] md:flex"
      style={{ "--surface": "hsl(var(--card))" } as React.CSSProperties}
      aria-label="Search result preview"
    >
      {!item ? (
        <PreviewEmptyState message="Select a result." hint="Move with ↑ ↓ in the list · Enter opens the item." />
      ) : (
        <div className="space-y-4">
          <div className="space-y-1 border-b border-border pb-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="rounded border border-border px-1.5 py-0.5 font-medium text-foreground">
                {item.badge}
              </span>
              {item.date ? <span>{formatDate(item.date)}</span> : null}
            </div>
            <h2 className="text-base font-semibold leading-snug">{item.title}</h2>
            <p className="text-xs text-muted-foreground">{item.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpen(item)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground outline-none hover:bg-primary/90 focus:ring-2 focus:ring-ring"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              {item.kind === "code" ? "Open in Azure DevOps" : "Open"}
            </button>
            {item.webUrl && item.kind !== "code" ? (
              <button
                type="button"
                onClick={() => onOpenExternal(item)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-field px-3 text-xs font-medium outline-none hover:bg-secondary focus:ring-2 focus:ring-ring"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Browser
              </button>
            ) : null}
            {item.webUrl ? (
              <button
                type="button"
                onClick={() => onCopyUrl(item)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-field px-3 text-xs font-medium outline-none hover:bg-secondary focus:ring-2 focus:ring-ring"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy link
              </button>
            ) : null}
          </div>

          <dl className="grid grid-cols-[120px_1fr] gap-y-2 rounded-md border border-border bg-muted/40 p-3 text-xs">
            {item.kind === "pullRequests" ? (
              <>
                <dt className="text-muted-foreground">Project</dt>
                <dd>{item.data.projectName}</dd>
                <dt className="text-muted-foreground">Repository</dt>
                <dd>{item.data.repositoryName}</dd>
                <dt className="text-muted-foreground">Branches</dt>
                <dd>{item.data.sourceRefName} → {item.data.targetRefName}</dd>
                <dt className="text-muted-foreground">Author</dt>
                <dd>{item.data.createdBy ?? "—"}</dd>
                <dt className="text-muted-foreground">Status</dt>
                <dd className="capitalize">{item.data.isDraft ? `${item.data.status} (draft)` : item.data.status}</dd>
              </>
            ) : item.kind === "workItems" ? (
              <>
                <dt className="text-muted-foreground">Project</dt>
                <dd>{item.data.projectName}</dd>
                <dt className="text-muted-foreground">Type</dt>
                <dd>{item.data.workItemType}</dd>
                <dt className="text-muted-foreground">State</dt>
                <dd>{item.data.state}</dd>
                <dt className="text-muted-foreground">Assigned to</dt>
                <dd>{item.data.assignedTo ?? "Unassigned"}</dd>
              </>
            ) : item.kind === "wiki" ? (
              <>
                <dt className="text-muted-foreground">Project</dt>
                <dd>{item.data.projectName}</dd>
                <dt className="text-muted-foreground">Wiki</dt>
                <dd>{item.data.wikiName}</dd>
                <dt className="text-muted-foreground">Page path</dt>
                <dd className="break-all font-mono">{item.data.pagePath}</dd>
              </>
            ) : (
              <>
                <dt className="text-muted-foreground">Project</dt>
                <dd>{item.data.projectName}</dd>
                <dt className="text-muted-foreground">Repository</dt>
                <dd>{item.data.repositoryName}</dd>
                <dt className="text-muted-foreground">Branch</dt>
                <dd>{item.data.branchName ?? "—"}</dd>
                <dt className="text-muted-foreground">File path</dt>
                <dd className="break-all font-mono">{item.data.path}</dd>
              </>
            )}
          </dl>

          <p className="text-3xs text-muted-foreground">
            Keys: <kbd>Enter</kbd> Open · <kbd>O</kbd> / <kbd>Ctrl+Enter</kbd> Browser · <kbd>C</kbd> Copy link · <kbd>↑↓</kbd> / <kbd>J K</kbd> Move
          </p>
        </div>
      )}
    </div>
  );
}
