import { useState, useMemo, useRef } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { listMyWorkItems, listFollowedWorkItems, runAssignedWorkItemInvestigations, commandErrorMessage } from '@/lib/azdoCommands';
import { pushToast } from '@/lib/toast';
import { ConfirmDialog, useConfirm } from '@/components/ConfirmDialog';
import { useActiveOrganizationId } from '@/lib/useActiveConnection';
import { matchesWorkItemQuery, parseSearchQuery } from '@/lib/searchQuery';
import { HeaderToolbarPortal } from '@/components/HeaderToolbarSlot';
import { ErrorState } from '@/components/StateDisplay';
import { WorkItemsGrid } from './WorkItemsGrid';
import { FollowedWorkItemsProvider, followedWorkItemKey } from './FollowedWorkItemsContext';
import { WorkItemFilterBar } from './WorkItemFilterBar';
import { WorkItemTemplatesPanel } from './WorkItemTemplatesPanel';
import { CreateWorkItemDialog, type CreateWorkItemDraft } from './CreateWorkItemDialog';
import { toMatchTarget } from './workItemMatchTarget';
import { InvestigateSplitButton, type InvestigateAgentChoice } from './InvestigateSplitButton';
import { workItemQueryKeys } from './queryKeys';

export function MyWorkItemsPanel() {
  const selectedOrganizationId = useActiveOrganizationId();
  const [filter, setFilter] = useState("");
  const [createDraft, setCreateDraft] = useState<CreateWorkItemDraft | null>(null);
  const [createdStatus, setCreatedStatus] = useState<string | null>(null);
  const statusTimeoutRef = useRef<number | null>(null);

  const assignedQuery = useQuery({
    queryKey: workItemQueryKeys.myItems(selectedOrganizationId),
    queryFn: () => listMyWorkItems({ organizationId: selectedOrganizationId }),
    enabled: !!selectedOrganizationId,
    staleTime: 5 * 60_000,
  });
  // The local follow watchlist (#304) is separate from what is assigned to the user.
  const followedQuery = useQuery({
    queryKey: workItemQueryKeys.follows(selectedOrganizationId),
    queryFn: () => listFollowedWorkItems({ organizationId: selectedOrganizationId }),
    enabled: !!selectedOrganizationId,
    staleTime: 60_000,
  });
  // One list: what is assigned to me plus what I follow locally (starred in the grid).
  const query = assignedQuery;
  const { confirm, dialogProps } = useConfirm();
  const [investigateAgent, setInvestigateAgent] = useState<InvestigateAgentChoice>('');
  const investigateAll = useMutation({
    mutationFn: () => runAssignedWorkItemInvestigations(investigateAgent || undefined),
    onSuccess: (count) =>
      pushToast(
        count === 0
          ? 'No assigned work item is waiting for an investigation.'
          : `Investigating ${count} work items, three at a time. Results appear in the result folder.`,
        undefined,
        5000,
      ),
    onError: (error) => pushToast(commandErrorMessage(error)),
  });

  const followedKeys = useMemo(
    () => new Set((followedQuery.data ?? []).map((item) => followedWorkItemKey(item.organizationId, item.id))),
    [followedQuery.data],
  );
  const allResults = useMemo(() => {
    const assigned = assignedQuery.data ?? [];
    const seen = new Set(assigned.map((item) => followedWorkItemKey(item.organizationId, item.id)));
    const extras = (followedQuery.data ?? []).filter(
      (item) => !seen.has(followedWorkItemKey(item.organizationId, item.id)),
    );
    return extras.length === 0 ? assigned : [...assigned, ...extras];
  }, [assignedQuery.data, followedQuery.data]);
  const results = useMemo(() => {
    const parsed = parseSearchQuery(filter);
    if (parsed.filters.length === 0 && parsed.text.length === 0) return allResults;
    return allResults.filter((item) => matchesWorkItemQuery(toMatchTarget(item), parsed));
  }, [allResults, filter]);

  function showCreatedStatus(message: string) {
    setCreatedStatus(message);
    if (statusTimeoutRef.current !== null) window.clearTimeout(statusTimeoutRef.current);
    statusTimeoutRef.current = window.setTimeout(() => setCreatedStatus(null), 5000);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <HeaderToolbarPortal>
        <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setCreateDraft({})}
          title="Create a new work item"
          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New item
        </button>
        <WorkItemTemplatesPanel
          onApplyTemplate={(fields) =>
            setCreateDraft({
              workItemType: fields.workItemType,
              title: fields.title,
              priority: fields.priority != null ? String(fields.priority) : undefined,
              areaPath: fields.areaPath,
              iterationPath: fields.iteration,
              tags: fields.tags.join("; "),
            })
          }
        />
        <span aria-hidden="true" className="h-4 w-px bg-border" />
        <InvestigateSplitButton
          agent={investigateAgent}
          onAgentChange={setInvestigateAgent}
          pending={investigateAll.isPending}
          label="Investigate all"
          collapseLabel
          title="Investigate every unhandled work item assigned to you, three at a time"
          onRun={() =>
            confirm({
              title: 'Investigate all assigned work items?',
              message:
                'The agent investigates every New or Active work item assigned to you that was changed in the last 30 days and has no result yet, three at a time. This uses the agent and its model for each one.',
              confirmLabel: 'Start',
              onConfirm: () => investigateAll.mutate(),
            })
          }
        />
        </div>
      </HeaderToolbarPortal>
      {createdStatus ? (
        <span role="status" className="shrink-0 truncate text-2xs text-muted-foreground">
          {createdStatus}
        </span>
      ) : null}
      {query.isError ? (
        <ErrorState message={commandErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : followedQuery.isError ? (
        <ErrorState message={commandErrorMessage(followedQuery.error)} onRetry={() => void followedQuery.refetch()} />
      ) : null}

      <FollowedWorkItemsProvider value={followedKeys}>
      <WorkItemsGrid
        activeExternalFilterCount={filter.trim() ? 1 : 0}
        dataUpdatedAt={query.dataUpdatedAt}
        isFetching={(query.isFetching && query.data !== undefined) || followedQuery.isFetching}
        loading={query.isFetching && query.data === undefined}
        onClearExternalFilters={() => setFilter("")}
        results={results}
        searched={query.isSuccess || query.isFetching}
        autoFocus
        triageScope={`myWorkItems:${selectedOrganizationId}`}
        snoozeOrganizationId={selectedOrganizationId}
        filterBar={<WorkItemFilterBar value={filter} onChange={setFilter} />}
        agentList={{
          id: 'my-work-items',
          title: 'My work items (assigned to me, plus followed)',
          notes: [filter.trim() && `Text filter: ${filter.trim()}`],
        }}
      />
      </FollowedWorkItemsProvider>

      {dialogProps ? <ConfirmDialog {...dialogProps} /> : null}
      {createDraft ? (
        <CreateWorkItemDialog
          initialDraft={createDraft}
          onClose={() => setCreateDraft(null)}
          onCreated={(item) => showCreatedStatus(`Created #${item.id} "${item.title}".`)}
        />
      ) : null}
    </div>
  );
}
