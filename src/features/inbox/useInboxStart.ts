import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { commandErrorMessage, listWorkItemTypeStates, updateWorkItemFields, type WorkItemPreview } from "@/lib/azdoCommands";
import { invalidateWorkItemMutationCaches, workItemQueryKeys } from "@/features/work-items/queryKeys";
import { pushNotice, pushToast } from "@/lib/toast";
import type { InboxEntry } from "./inboxPresentation";

/** States of the Azure DevOps process templates before and after the work starts. */
const NOT_STARTED = ["New", "To Do", "Proposed", "Approved"];
const STARTED = ["Active", "In Progress", "Doing", "Committed"];

/** The state that means the work has started, unless it already has. A custom process may not have one of these. */
export function startStateFor(current: string, states: readonly string[]): string | null {
  return NOT_STARTED.includes(current) ? (STARTED.find((state) => states.includes(state)) ?? null) : null;
}

/** Start: moves an assigned work item to its "in progress" state. */
export function useInboxStart(
  entry: InboxEntry | null,
  workItem: WorkItemPreview | null,
  onStarted: (entry: InboxEntry) => void,
) {
  const queryClient = useQueryClient();
  const [startingId, setStartingId] = useState<number | null>(null);
  // A retry from a toast sees the state of the render it was made in.
  const saving = useRef(false);
  const states = useQuery({
    queryKey: workItemQueryKeys.typeStates(entry?.organizationId, entry?.projectId, workItem?.workItemType),
    queryFn: () => listWorkItemTypeStates({
      organizationId: entry?.organizationId,
      projectId: entry?.projectId ?? "",
      workItemType: workItem?.workItemType ?? "",
    }),
    enabled: !!entry && !!workItem && NOT_STARTED.includes(workItem.state ?? ""),
    staleTime: Infinity,
  });
  const state = entry && workItem ? startStateFor(workItem.state ?? "", states.data ?? []) : null;

  async function send(target: InboxEntry, value: string): Promise<void> {
    const { organizationId, projectId, subjectId: workItemId } = target;
    saving.current = true;
    setStartingId(target.id);
    try {
      await updateWorkItemFields({ organizationId, projectId, workItemId, fields: [{ referenceName: "System.State", value }] });
    } catch (error) {
      pushToast(`Could not set #${workItemId} to ${value}: ${commandErrorMessage(error)}`, () => begin(target, value));
      return;
    } finally {
      saving.current = false;
      setStartingId(null);
    }
    const queryKey = ["inboxWorkItem", organizationId, projectId, workItemId];
    // A read that started before the change would bring the old state back.
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<WorkItemPreview>(queryKey, (current) => current && { ...current, state: value });
    void queryClient.invalidateQueries({ queryKey });
    invalidateWorkItemMutationCaches(queryClient);
    onStarted(target);
  }

  function begin(target: InboxEntry, value: string) {
    if (saving.current) pushNotice("The last Start is still being saved. Try again in a moment.");
    else void send(target, value);
  }

  return {
    /** The state Start sets; null when there is nothing to start. */
    state,
    starting: startingId !== null && startingId === entry?.id,
    start() {
      if (entry && state) begin(entry, state);
    },
  };
}
