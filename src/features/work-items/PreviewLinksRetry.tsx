import { useMutation, useQueryClient } from "@tanstack/react-query";
import { commandErrorMessage, getWorkItemPreviewLinks, type WorkItemPreview } from "@/lib/azdoCommands";
import { workItemQueryKeys } from "./queryKeys";

export function PreviewLinksRetry({ preview, onRestored }: { preview: WorkItemPreview; onRestored: () => void }) {
  const client = useQueryClient();
  const { organizationId, projectId, id: workItemId } = preview;
  const retry = useMutation({
    mutationFn: () => getWorkItemPreviewLinks({ organizationId, projectId, workItemId }),
    onSuccess(links) {
      client.setQueriesData<WorkItemPreview>(
        { queryKey: workItemQueryKeys.previewRoot() },
        current => current?.relationsUnavailable && current.id === workItemId &&
          current.organizationId === organizationId && current.projectId === projectId
          ? { ...current, ...links, relationsUnavailable: false }
          : current,
      );
    },
  });
  return (
    <div role="alert" className="px-3 py-1 text-sm text-destructive">
      Related items, pull requests and attachments unavailable.{" "}
      {retry.isError && commandErrorMessage(retry.error)}{" "}
      <button type="button" className="underline" disabled={retry.isPending} onClick={() => retry.mutate(undefined, { onSuccess: onRestored })}>
        Retry links
      </button>
    </div>
  );
}
