import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  searchWorkItemAssignees,
  type Organization,
  type WorkItemPreview,
} from "@/lib/azdoCommands";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import { workItemQueryKeys } from "./queryKeys";
import {
  rankMentionCandidates,
  recentWorkItemAssigneeCandidates,
  sortSelfLast,
  workItemMentionPriorityNames,
} from "./workItemMentions";

/** The people an assignee picker offers for one work item: recent ones first, then those matching `query`. */
export function useAssigneeOptions({
  item,
  preview,
  selfOrg,
  open,
  query,
}: {
  item: { organizationId: string; projectId: string; id: number } | null;
  preview: WorkItemPreview | null;
  /** The item's organization, to list the signed-in user last. */
  selfOrg: Organization | undefined;
  open: boolean;
  query: string;
}) {
  const search = (term: string) => ({
    queryKey: workItemQueryKeys.assignees(item?.organizationId, item?.projectId, item?.id, term),
    queryFn: () =>
      searchWorkItemAssignees({
        organizationId: item!.organizationId,
        projectId: item!.projectId,
        workItemId: item!.id,
        query: term,
      }),
    staleTime: 60_000,
  });
  const defaultQuery = useQuery({ ...search(""), enabled: !!item && open });
  const debouncedQuery = useDebouncedValue(query, 200);
  const optionsQuery = useQuery({
    ...search(debouncedQuery),
    enabled: !!item && open && debouncedQuery.trim().length > 0,
    placeholderData: keepPreviousData,
  });

  const recent = useMemo(() => recentWorkItemAssigneeCandidates(preview), [preview]);
  const priorityNames = useMemo(() => workItemMentionPriorityNames(preview), [preview]);
  const options = useMemo(
    () =>
      sortSelfLast(
        rankMentionCandidates({
          recent: [...recent, ...(defaultQuery.data ?? [])],
          remote: optionsQuery.data ?? [],
          query,
          priorityNames,
        }),
        selfOrg,
      ),
    [defaultQuery.data, optionsQuery.data, query, priorityNames, recent, selfOrg],
  );

  return {
    options,
    defaultLoading: defaultQuery.isLoading,
    optionsLoading: optionsQuery.isLoading,
    defaultError: defaultQuery.isError ? commandErrorMessage(defaultQuery.error) : null,
    optionsError: optionsQuery.isError ? commandErrorMessage(optionsQuery.error) : null,
  };
}
