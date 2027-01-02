import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Loader2 } from "lucide-react";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import { commandErrorMessage, listWorkItemUpdates } from "@/lib/azdoCommands";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { workItemQueryKeys } from "./queryKeys";
import { workItemFieldLabel } from "./workItemPreviewHelpers";
import { previewHeaderClass } from "./PreviewSection";
import { SectionGrip, usePreviewSectionHeaderMoveProps } from "./PreviewSectionMover";

export function WorkItemHistorySection({ preview }: { preview: WorkItemPreview }) {
  const [open, setOpen] = useState(false);
  const move = usePreviewSectionHeaderMoveProps();
  const updatesQuery = useQuery({
    queryKey: workItemQueryKeys.updates(
      preview.organizationId,
      preview.projectId,
      preview.id,
    ),
    queryFn: () =>
      listWorkItemUpdates({
        organizationId: preview.organizationId,
        projectId: preview.projectId,
        workItemId: preview.id,
      }),
    enabled: open,
    staleTime: 60_000,
  });
  const updates = updatesQuery.data ?? [];

  return (
    <section className="min-w-0 pt-1">
      <div data-section-header className="sticky top-0 z-10 mb-0.5 bg-card pt-0.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        {...move}
        className={previewHeaderClass}
      >
        <ChevronRight
          className={`h-3 w-3 shrink-0 text-info transition-transform ${
            open ? "rotate-90" : ""
          }`}
          aria-hidden="true"
        />
        <h3 className="text-sm font-semibold leading-5 text-foreground">
          History
        </h3>
        {open && updatesQuery.isFetching ? (
          <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : null}
        <SectionGrip show={move !== null} />
      </button>
      </div>
      {open ? (
        updatesQuery.isError ? (
          <p className="mt-1 text-2xs text-destructive">
            {commandErrorMessage(updatesQuery.error)}
          </p>
        ) : updates.length === 0 && !updatesQuery.isFetching ? (
          <p className="mt-1 text-2xs text-muted-foreground">No field changes recorded.</p>
        ) : (
          <div className="mt-1 space-y-1.5">
            {updates.map((update) => (
              <article
                key={update.id}
                className="min-w-0 border-l-2 border-primary/30 pl-2 py-0.5"
              >
                <div className="flex min-w-0 items-baseline gap-1.5 text-2xs">
                  <span className="min-w-0 truncate font-semibold text-link">
                    {update.revisedBy ?? "Unknown"}
                  </span>
                  {update.revisedDate ? (
                    <span
                      className="order-first shrink-0 text-muted-foreground tabular-nums"
                      title={formatDate(update.revisedDate)}
                    >
                      {formatRelativeDate(update.revisedDate)}
                    </span>
                  ) : null}
                </div>
                <ul className="mt-0.5 space-y-0.5">
                  {update.changes.map((change) => (
                    <li
                      key={change.referenceName}
                      className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_minmax(0,1fr)] items-baseline gap-1 text-2xs leading-4"
                      title={change.referenceName}
                    >
                      <span className="text-muted-foreground [overflow-wrap:anywhere]">
                        {workItemFieldLabel(change.referenceName)}:
                      </span>
                      {change.oldValue ? (
                        <>
                          <span title={change.oldValue} className="truncate text-muted-foreground line-through">
                            {change.oldValue}
                          </span>
                          <span aria-hidden="true" className="text-muted-foreground">→</span>
                        </>
                      ) : null}
                      <span title={change.newValue ?? undefined} className={`${change.oldValue ? "col-start-4" : "col-start-2 col-span-3"} truncate font-medium`}>{change.newValue ?? "(cleared)"}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )
      ) : null}
    </section>
  );
}
