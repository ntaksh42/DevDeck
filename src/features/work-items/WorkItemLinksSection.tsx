import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import type { WorkItemLinkType, WorkItemPreview } from "@/lib/azdoCommands";
import { addWorkItemLink, commandErrorMessage, removeWorkItemLink } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { parseLinkTargetId } from "./parseLinkTargetId";
import { workItemQueryKeys } from "./queryKeys";
import { REMOVABLE_LINK_TYPES, WORK_ITEM_LINK_TYPES } from "./workItemPreviewHelpers";
import { PREVIEW_TEXT_INSET } from "@/components/PreviewBand";
import { WorkItemStatePill, WorkItemTypeBadge } from "./WorkItemBadges";
import { PreviewSection } from "./PreviewSection";
import { NativeSelect } from "@/components/SearchBar";
import { isImeComposing } from "@/lib/utils";

export function WorkItemLinksSection({ preview }: { preview: WorkItemPreview }) {
  const key = JSON.stringify([preview.organizationId, preview.projectId, preview.id]);
  return <WorkItemLinks key={key} preview={preview} />;
}

function WorkItemLinks({ preview }: { preview: WorkItemPreview }) {
  const linkQueryClient = useQueryClient();
  const [newLinkType, setNewLinkType] = useState<WorkItemLinkType>("Related");
  const [newLinkTargetId, setNewLinkTargetId] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);

  function invalidatePreview() {
    void linkQueryClient.invalidateQueries({ queryKey: workItemQueryKeys.previewRoot() });
  }

  const addLinkMutation = useMutation({
    mutationFn: ({ input }: { input: Parameters<typeof addWorkItemLink>[0]; targetText: string }) =>
      addWorkItemLink(input),
    onSuccess: (_result, { targetText }) => {
      setLinkError(null);
      setNewLinkTargetId((current) => current === targetText ? "" : current);
      invalidatePreview();
    },
    onError: (mutationError) => setLinkError(commandErrorMessage(mutationError)),
  });
  const removeLinkMutation = useMutation({
    mutationFn: removeWorkItemLink,
    onSuccess: () => {
      setLinkError(null);
      invalidatePreview();
    },
    onError: (mutationError) => setLinkError(commandErrorMessage(mutationError)),
  });
  const linkMutationPending = addLinkMutation.isPending || removeLinkMutation.isPending;

  function submitNewLink() {
    if (linkMutationPending) return;
    const parsed = parseLinkTargetId(newLinkTargetId, preview.id);
    if ("error" in parsed) {
      setLinkError(parsed.error);
      return;
    }
    addLinkMutation.mutate({
      targetText: newLinkTargetId,
      input: {
        organizationId: preview.organizationId,
        projectId: preview.projectId,
        workItemId: preview.id,
        targetId: parsed.targetId,
        linkType: newLinkType,
      },
    });
  }

  return (
    <PreviewSection collapseId="links" title={`Links (${preview.relations.length})`}>
      <div className="divide-y divide-border">
        {preview.relations.map((relation) => (
          <div key={`${relation.relationType}:${relation.id}`} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (relation.webUrl) openExternalUrl(relation.webUrl);
              }}
              className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 py-1 pr-1.5 text-left text-xs hover:bg-secondary ${PREVIEW_TEXT_INSET}`}
              title={relation.webUrl ?? undefined}
            >
              <span className="max-w-16 shrink-0 truncate text-2xs font-bold text-muted-foreground">
                {relation.relationType}
              </span>
              <span className="shrink-0 font-mono text-2xs text-primary">
                #{relation.id}
              </span>
              {relation.workItemType ? (
                <WorkItemTypeBadge type={relation.workItemType} />
              ) : null}
              <span className="order-last min-w-0 flex-[1_0_min(100%,9rem)] truncate">
                {relation.title ?? (preview.relationTitlesPending ? "…" : "(unresolved)")}
              </span>
              {relation.state ? <WorkItemStatePill state={relation.state} /> : null}
            </button>
            {REMOVABLE_LINK_TYPES.has(relation.relationType) ? (
              <button
                type="button"
                disabled={linkMutationPending}
                onClick={() =>
                  removeLinkMutation.mutate({
                    organizationId: preview.organizationId,
                    projectId: preview.projectId,
                    workItemId: preview.id,
                    targetId: relation.id,
                    linkType: relation.relationType as WorkItemLinkType,
                  })
                }
                aria-label={`Remove ${relation.relationType} link to #${relation.id}`}
                title="Remove link"
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-50"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {/* relative: contain the absolutely-positioned sr-only label; without a
          positioned ancestor it escapes every overflow clip and stretches the
          document scroll area (window scrollbar bug). */}
      <div className="relative mt-1.5 flex flex-wrap items-center gap-1">
        <label className="sr-only" htmlFor="add-link-type">
          Link type
        </label>
        <NativeSelect
          compact
          id="add-link-type"
          value={newLinkType}
          onChange={(event) => setNewLinkType(event.target.value as WorkItemLinkType)}
        >
          {WORK_ITEM_LINK_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </NativeSelect>
        <input
          value={newLinkTargetId}
          onChange={(event) => setNewLinkTargetId(event.target.value)}
          onKeyDown={(event) => {
            if (isImeComposing(event)) return;
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              submitNewLink();
            }
          }}
          inputMode="numeric"
          placeholder="Work item #"
          aria-label="Link target work item id"
          className="h-7 min-w-16 w-24 flex-1 rounded border border-input bg-field px-1.5 text-2xs outline-none focus:ring-2 focus:ring-ring"
        />
        <button
          type="button"
          disabled={linkMutationPending || !newLinkTargetId.trim()}
          onClick={submitNewLink}
          className="inline-flex h-7 items-center gap-0.5 rounded border border-border bg-card px-2 text-2xs font-medium hover:bg-secondary disabled:opacity-50"
        >
          <Plus className="h-3 w-3" aria-hidden="true" /> Add
        </button>
      </div>
      {linkError ? (
        <p role="alert" className="mt-1 text-2xs text-destructive">
          {linkError}
        </p>
      ) : null}
    </PreviewSection>
  );
}
