import { useState, useMemo, useRef } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Star } from 'lucide-react';
import { listMyWorkItems, listFollowedWorkItems, runAssignedWorkItemInvestigations, commandErrorMessage } from '@/lib/azdoCommands';
import { pushToast } from '@/lib/toast';
import { ConfirmDialog, useConfirm } from '@/components/ConfirmDialog';
import { useActiveOrganizationId } from '@/lib/useActiveConnection';
import { matchesWorkItemQuery, parseSearchQuery } from '@/lib/searchQuery';
import { HeaderToolbarPortal } from '@/components/HeaderToolbarSlot';
import { ErrorState } from '@/components/StateDisplay';
import { WorkItemsGrid } from './WorkItemsGrid';
import { WorkItemFilterBar } from './WorkItemFilterBar';
import { WorkItemTemplatesPanel } from './WorkItemTemplatesPanel';
import { CreateWorkItemDialog, type CreateWorkItemDraft } from './CreateWorkItemDialog';
import { toMatchTarget } from './workItemMatchTarget';
import { InvestigateSplitButton, type InvestigateAgentChoice } from './InvestigateSplitButton';
import { workItemQueryKeys } from './queryKeys';

type WorkItemScope = 'assigned' | 'followed';

export function MyWorkItemsPanel() {
  const selectedOrganizationId = useActiveOrganizationId();
  const [filter, setFilter] = useState("");
  const [scope, setScope] = useState<WorkItemScope>('assigned');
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
  const query = scope === 'assigned' ? assignedQuery : followedQuery;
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

  const allResults = query.data ?? [];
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
        <div
          role="group"
          aria-label="Work item scope"
          className="inline-flex h-7 items-center rounded-md border border-border p-0.5"
        >
          <button
            type="button"
            aria-pressed={scope === 'assigned'}
            onClick={() => setScope('assigned')}
            title="Work items assigned to you"
            className={`inline-flex h-5 items-center rounded px-2 text-xs font-medium ${scope === 'assigned' ? 'bg-secondary text-foreground' : 'hover:bg-secondary/60'}`}
          >
            Assigned to me
          </button>
          <button
            type="button"
            aria-pressed={scope === 'followed'}
            onClick={() => setScope('followed')}
            title="Work items you are following"
            className={`inline-flex h-5 items-center gap-1 rounded px-2 text-xs font-medium ${scope === 'followed' ? 'bg-secondary text-foreground' : 'hover:bg-secondary/60'}`}
          >
            <Star className="h-3 w-3" aria-hidden="true" />
            Followed
          </button>
        </div>
        <button
          type="button"
          onClick={() => setCreateDraft({})}
          title="Create a new work item"
          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New item
        </button>
        <InvestigateSplitButton
          agent={investigateAgent}
          onAgentChange={setInvestigateAgent}
          pending={investigateAll.isPending}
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
        </div>
      </HeaderToolbarPortal>
      {createdStatus ? (
        <span role="status" className="shrink-0 truncate text-2xs text-muted-foreground">
          {createdStatus}
        </span>
      ) : null}
      {query.isError ? (
        <ErrorState message={commandErrorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : null}

      <WorkItemsGrid
        activeExternalFilterCount={filter.trim() ? 1 : 0}
        dataUpdatedAt={query.dataUpdatedAt}
        isFetching={query.isFetching && query.data !== undefined}
        loading={query.isFetching && query.data === undefined}
        onClearExternalFilters={() => setFilter("")}
        results={results}
        searched={query.isSuccess || query.isFetching}
        autoFocus
        emptyMessage={
          scope === 'followed'
            ? 'No followed work items. Follow one from its preview panel.'
            : undefined
        }
        triageScope={`${scope === 'assigned' ? 'myWorkItems' : 'followedWorkItems'}:${selectedOrganizationId}`}
        snoozeOrganizationId={selectedOrganizationId}
        filterBar={<WorkItemFilterBar value={filter} onChange={setFilter} />}
        agentList={{
          id: scope === 'assigned' ? 'my-work-items' : 'followed-work-items',
          title: scope === 'assigned' ? 'My work items (assigned to me)' : 'Followed work items',
          notes: [filter.trim() && `Text filter: ${filter.trim()}`],
        }}
      />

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
