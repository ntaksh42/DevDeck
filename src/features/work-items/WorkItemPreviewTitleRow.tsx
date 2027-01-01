import type { WorkItemPreview } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { TitleEditor } from "./PreviewEditors";
import { WorkItemStatePill, WorkItemTypeBadge } from "./WorkItemBadges";

/** Parent, id, type and editable title at the top of the work item preview. */
export function WorkItemPreviewTitleRow({
  preview,
  showState,
  onTitleChange,
  titlePending,
}: {
  preview: WorkItemPreview;
  /** Off when the State field below already shows it. */
  showState: boolean;
  onTitleChange: (title: string) => Promise<boolean>;
  titlePending: boolean;
}) {
  const parent = preview.relations.find((relation) => relation.relationType === "Parent");
  return (
    <>
      {parent ? (
        <button
          type="button"
          data-work-item-parent="true"
          disabled={!parent.webUrl}
          onClick={() => {
            if (parent.webUrl) openExternalUrl(parent.webUrl);
          }}
          title={`Parent #${parent.id}: ${parent.title ?? ""} (opens in the browser)`}
          className="flex max-w-full items-center gap-1 rounded text-left text-2xs leading-4 text-muted-foreground hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <span className="shrink-0">{parent.workItemType ?? "Parent"}</span>
          <span className="shrink-0 font-mono text-link">#{parent.id}</span>
          <span className="min-w-0 truncate">{parent.title ?? (preview.relationTitlesPending ? "…" : "(unresolved)")}</span>
          <span aria-hidden="true" className="shrink-0">›</span>
        </button>
      ) : null}
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 font-mono text-2xs font-bold leading-5 text-muted-foreground">
          #{preview.id}
        </span>
        {preview.workItemType ? (
          <span className="flex shrink-0">
            <WorkItemTypeBadge type={preview.workItemType} />
          </span>
        ) : null}
        {preview.state && showState ? (
          <span className="flex shrink-0">
            <WorkItemStatePill state={preview.state} />
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <TitleEditor
            key={JSON.stringify([preview.organizationId, preview.projectId, preview.id])}
            current={preview.title}
            onSubmit={onTitleChange}
            pending={titlePending}
          />
        </div>
      </div>
    </>
  );
}
