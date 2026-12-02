import { useEffect, useMemo, useRef, useState } from "react";
import { HeaderToolbarPortal } from "@/components/HeaderToolbarSlot";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Plus } from "lucide-react";
import {
  commandErrorMessage,
  listPipelineApprovals,
  listPipelineDefinitions,
  listPipelineProjects,
  updatePipelineApproval,
} from "@/lib/azdoCommands";
import { useActiveOrganizationId } from "@/lib/useActiveConnection";
import { DockableWorkspace, type DockablePanelSpec } from "@/components/DockableWorkspace";
import { usePublishAgentListScope } from "@/components/agent/agentListScope";
import { approvalsAgentList } from "./pipelineAgent";
import { PreviewToolbarSlotProvider, usePreviewToolbarSlot } from "@/components/PreviewToolbarSlot";
import { FilterableSelect } from "./FilterableSelect";
import { NO_RUN_FILTERS, type PipelineRunFilters } from "./pipelineBoard";
import { PipelineApprovalsPanel } from "./PipelineApprovalsPanel";
import { PipelineDefinitionPanel } from "./PipelineDefinitionPanel";
import { PipelineFilterBar } from "./PipelineFilterBar";
import { PipelineQueuePopover } from "./PipelineQueuePopover";
import { PipelineRunDetailPanel } from "./PipelineRunDetailPanel";
import { PipelineSubscriptionsBoard } from "./PipelineSubscriptionsBoard";
import { PipelineWatchSuggestions } from "./PipelineWatchSuggestions";
import {
  addSubscription,
  isSubscribed,
  loadPipelineSubscriptions,
  MAX_SUBSCRIPTIONS,
  type PipelineSubscription,
  removeSubscription,
  savePipelineSubscriptions,
} from "./pipelineSubscriptionsStorage";
import { useQueueRunForm } from "./useQueueRunForm";

export { toSourceBranchRef } from "./useQueueRunForm";

const DEFAULT_PIPELINE_PREVIEW_WIDTH = 460;
const MIN_PIPELINE_PREVIEW_WIDTH = 320;
const MAX_PIPELINE_PREVIEW_WIDTH = 8192;
const PIPELINE_PREVIEW_WIDTH_STORAGE_KEY = "azdodeck:layout:pipelinePreviewWidth";

export function PipelinesView() {
  const selectedOrganizationId = useActiveOrganizationId();
  const [projectId, setProjectId] = useState("");
  const [definitionId, setDefinitionId] = useState<number | null>(null);
  // Run shown in the detail panel, chosen from a watched pipeline's history
  // (possibly in another project).
  const [detailTarget, setDetailTarget] = useState<{
    organizationId: string;
    projectId: string;
    definitionId: number;
    buildId: number;
  } | null>(null);
  // Run previewed while nothing is selected (reported by the board), so the
  // preview is never blank when the list has runs.
  const [defaultTarget, setDefaultTarget] = useState<NonNullable<typeof detailTarget> | null>(null);
  const [subscriptions, setSubscriptions] = useState<PipelineSubscription[]>(() =>
    loadPipelineSubscriptions(),
  );
  const [watchToast, setWatchToast] = useState<string | null>(null);
  const [filters, setFilters] = useState<PipelineRunFilters>(NO_RUN_FILTERS);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const queueButtonRef = useRef<HTMLButtonElement | null>(null);
  const queueWasOpenRef = useRef(false);
  const previewToolbar = usePreviewToolbarSlot();
  const boardToolbar = usePreviewToolbarSlot();
  const projectsQuery = useQuery({
    queryKey: ["pipelineProjects", selectedOrganizationId],
    queryFn: () => listPipelineProjects({ organizationId: selectedOrganizationId }),
    enabled: !!selectedOrganizationId,
    staleTime: 5 * 60_000,
  });
  const projectOptions = projectsQuery.data ?? [];

  // Auto-select a valid project for the active connection so the view loads
  // runs without manual setup and never queries a previous connection's id.
  useEffect(() => {
    if (projectOptions.length === 0) return;
    if (!projectOptions.some((project) => project.id === projectId)) {
      setProjectId(projectOptions[0].id);
      setDefinitionId(null);
      setDetailTarget(null);
    }
  }, [projectId, projectOptions]);

  const selectedProject = projectOptions.find((project) => project.id === projectId);

  const definitionsQuery = useQuery({
    queryKey: ["pipelineDefinitions", selectedOrganizationId, projectId],
    queryFn: () => listPipelineDefinitions({ organizationId: selectedOrganizationId, projectId }),
    enabled: !!selectedOrganizationId && !!selectedProject,
    staleTime: 5 * 60_000,
  });
  const definitionOptions = definitionsQuery.data ?? [];

  const queryClient = useQueryClient();
  const approvalsQuery = useQuery({
    queryKey: ["pipelineApprovals", selectedOrganizationId, projectId],
    queryFn: () =>
      listPipelineApprovals({ organizationId: selectedOrganizationId, projectId }),
    enabled: !!selectedOrganizationId && !!selectedProject,
    staleTime: 30_000,
  });
  usePublishAgentListScope(
    approvalsQuery.data?.length ? approvalsAgentList(approvalsQuery.data, selectedProject?.name) : null,
  );
  const approvalMutation = useMutation({
    mutationFn: updatePipelineApproval,
    onSuccess: (_data, target) => {
      void queryClient.invalidateQueries({
        queryKey: ["pipelineApprovals", target.organizationId, target.projectId],
      });
    },
  });
  // A failed approval belongs to the project it was made in.
  useEffect(() => {
    approvalMutation.reset();
  }, [selectedOrganizationId, projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendingApprovalId = approvalMutation.isPending
    ? (approvalMutation.variables?.approvalId ?? null)
    : null;

  const selectedDefinition =
    definitionId != null
      ? definitionOptions.find((definition) => definition.id === definitionId)
      : undefined;
  const projectSelectOptions = useMemo(
    () => projectOptions.map((project) => ({ value: project.id, label: project.name })),
    [projectOptions],
  );
  const definitionSelectOptions = useMemo(
    () => [
      { value: "", label: "All pipelines" },
      ...definitionOptions.map((definition) => ({
        value: String(definition.id),
        label: definition.name,
      })),
    ],
    [definitionOptions],
  );

  const previewTarget = detailTarget ?? defaultTarget;

  const canSubscribe = definitionId != null && !!selectedProject && !!selectedDefinition;
  const selectedIsSubscribed =
    definitionId != null &&
    isSubscribed(subscriptions, selectedOrganizationId, projectId, definitionId);

  function persistSubscriptions(next: PipelineSubscription[]) {
    setSubscriptions(next);
    savePipelineSubscriptions(next);
  }

  // Adds candidates in order; a full watch list stops the batch with a toast.
  function addWatches(candidates: { id: number; name: string }[]) {
    if (!selectedProject) return;
    let next = subscriptions;
    for (const candidate of candidates) {
      const result = addSubscription(next, {
        organizationId: selectedOrganizationId,
        projectId,
        projectName: selectedProject.name,
        definitionId: candidate.id,
        definitionName: candidate.name,
      });
      if (result.status === "limit") {
        setWatchToast(`Watch limit reached (${MAX_SUBSCRIPTIONS}). Remove one to add another.`);
        window.setTimeout(() => setWatchToast(null), 3000);
        break;
      }
      next = result.subscriptions;
    }
    if (next !== subscriptions) persistSubscriptions(next);
  }

  function handleSubscribe() {
    if (!canSubscribe || definitionId == null || !selectedProject || !selectedDefinition) return;
    if (selectedIsSubscribed) {
      persistSubscriptions(
        removeSubscription(subscriptions, selectedOrganizationId, projectId, definitionId),
      );
      return;
    }
    addWatches([{ id: definitionId, name: selectedDefinition.name }]);
  }

  const canQueue = definitionId != null && !!selectedProject && !!selectedDefinition;
  const queueForm = useQueueRunForm({
    organizationId: selectedOrganizationId,
    projectId,
    definitionId,
    canQueue,
    definitionName: selectedDefinition?.name,
  });
  const { queueOpen, setQueueOpen, setQueueBranch, setQueueError, setQueueParams, setQueueParamValues, queueNotice, setQueueNotice } =
    queueForm;

  // When the queue popover closes (Esc, Cancel, or after queueing) focus would
  // fall to <body>; hand it back to the button that opened it. A click
  // elsewhere has already moved focus, so that case is left alone.
  useEffect(() => {
    if (!queueOpen && queueWasOpenRef.current) {
      const active = document.activeElement;
      if (!active || active === document.body) queueButtonRef.current?.focus();
    }
    queueWasOpenRef.current = queueOpen;
  }, [queueOpen]);

  useEffect(() => {
    setDefinitionId(null);
    setDetailTarget(null);
    setQueueNotice(null);
  }, [selectedOrganizationId]);

  // Drafts belong to the pipeline they were opened for.
  useEffect(() => {
    setQueueOpen(false);
    setQueueError(null);
    setQueueParams("");
    setQueueParamValues({});
    setQueueBranch(null);
  }, [selectedOrganizationId, projectId, definitionId, setQueueOpen]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* The project / pipeline pickers live in the header next to the
          breadcrumb, so the list starts at the same height as other views. */}
      <HeaderToolbarPortal>
      <div className="relative flex min-w-0 flex-1 items-center">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="w-64 shrink">
            <FilterableSelect
              ariaLabel="Project"
              value={projectId}
              options={projectSelectOptions}
              disabled={projectsQuery.isLoading || projectOptions.length === 0}
              placeholder={projectOptions.length === 0 ? "No projects" : "Select a project"}
              onChange={(next) => {
                setProjectId(next);
                setDefinitionId(null);
              }}
            />
          </div>

          <div className="w-64 shrink">
            <FilterableSelect
              ariaLabel="Pipeline"
              value={definitionId == null ? "" : String(definitionId)}
              options={definitionSelectOptions}
              disabled={definitionsQuery.isLoading || definitionOptions.length === 0}
              placeholder="All pipelines"
              onChange={(next) => setDefinitionId(next ? Number(next) : null)}
            />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleSubscribe}
              disabled={!canSubscribe}
              title={
                !canSubscribe
                  ? "Select a pipeline to watch its history"
                  : selectedIsSubscribed
                    ? "Remove this pipeline from the watch list"
                    : "Watch this pipeline's run history"
              }
              aria-pressed={selectedIsSubscribed}
              aria-label={selectedIsSubscribed ? "Watching" : "Watch"}
              className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                selectedIsSubscribed
                  ? "border-success bg-card text-success"
                  : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="hidden xl:inline">{selectedIsSubscribed ? "Watching" : "Watch"}</span>
            </button>
            <button
              ref={queueButtonRef}
              type="button"
              data-queue-trigger="true"
              onClick={() => {
                setQueueError(null);
                setQueueOpen(!queueOpen);
              }}
              disabled={!canQueue}
              aria-expanded={queueOpen}
              aria-haspopup="dialog"
              aria-label="Queue run"
              title={canQueue ? "Queue a new run of this pipeline" : "Select a pipeline to queue a run"}
              className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span className="hidden xl:inline">Queue run</span>
            </button>
          </div>

          <div className="min-w-[8rem] flex-1">
          {projectId && (approvalsQuery.data?.length || approvalMutation.isError) ? (
            <PipelineApprovalsPanel
              approvals={approvalsQuery.data ?? []}
              pendingApprovalId={pendingApprovalId}
              error={
                approvalMutation.isError ? commandErrorMessage(approvalMutation.error) : null
              }
              expanded={approvalsOpen}
              onExpandedChange={setApprovalsOpen}
              onAct={(approvalId, status) =>
                approvalMutation.mutate({
                  organizationId: selectedOrganizationId,
                  projectId,
                  approvalId,
                  status,
                })
              }
            />
          ) : null}
          </div>
        </div>

        {queueOpen && canQueue ? (
          <PipelineQueuePopover
            form={queueForm}
            definitionName={selectedDefinition?.name}
            onClose={() => setQueueOpen(false)}
          />
        ) : null}
      </div>
      </HeaderToolbarPortal>
      {queueNotice ? (
        <p role="status" className="shrink-0 text-xs text-success">{queueNotice}</p>
      ) : null}

      <DockableWorkspace
        storageKey={`${PIPELINE_PREVIEW_WIDTH_STORAGE_KEY}:dockview:v1`}
        panels={[
          {
            id: "grid",
            title: "Watched pipelines",
            minWidth: 480,
            headerActions: (
              <div className="flex h-full min-w-0 items-center gap-1">
                <PipelineFilterBar filters={filters} onChange={setFilters} />
                {boardToolbar.slot}
              </div>
            ),
            content: (
              <PipelineSubscriptionsBoard
                organizationId={selectedOrganizationId}
                subscriptions={subscriptions}
                selectedBuildId={detailTarget?.buildId ?? null}
                filters={filters}
                approvalCount={approvalsQuery.data?.length ?? 0}
                approvalsOpen={approvalsOpen}
                toolbarSlot={boardToolbar.element}
                onToggleApprovals={() => setApprovalsOpen((open) => !open)}
                emptyContent={
                  <PipelineWatchSuggestions
                    projectName={selectedProject?.name ?? null}
                    definitions={definitionOptions}
                    onWatch={(id) => {
                      const definition = definitionOptions.find((option) => option.id === id);
                      if (definition) addWatches([definition]);
                    }}
                    onWatchAll={() => addWatches(definitionOptions)}
                  />
                }
                onSelectRun={(selection) => setDetailTarget(selection)}
                onDefaultRunChange={setDefaultTarget}
                onRemove={(removeProjectId, removeDefinitionId) => {
                  persistSubscriptions(
                    removeSubscription(
                      subscriptions,
                      selectedOrganizationId,
                      removeProjectId,
                      removeDefinitionId,
                    ),
                  );
                  // Clear the detail panel only if it is showing a run from the exact
                  // pipeline that was just unwatched, identified by project and
                  // definition (other pipelines in the same project stay shown).
                  if (
                    detailTarget?.projectId === removeProjectId &&
                    detailTarget?.definitionId === removeDefinitionId
                  ) {
                    setDetailTarget(null);
                  }
                }}
              />
            ),
          },
          {
            id: "preview",
            title: "Preview",
            position: { relativeTo: "grid", direction: "right" },
            initialWidth: DEFAULT_PIPELINE_PREVIEW_WIDTH,
            minWidth: MIN_PIPELINE_PREVIEW_WIDTH,
            maxWidth: MAX_PIPELINE_PREVIEW_WIDTH,
            headerActions: previewToolbar.slot,
            content: (
              <PreviewToolbarSlotProvider value={previewToolbar.element}>
                {detailTarget == null && definitionId != null && selectedDefinition ? (
                  <PipelineDefinitionPanel
                    organizationId={selectedOrganizationId}
                    projectId={projectId}
                    definitionId={definitionId}
                    definitionName={selectedDefinition.name}
                  />
                ) : (
                  <PipelineRunDetailPanel
                    organizationId={previewTarget?.organizationId ?? selectedOrganizationId}
                    projectId={previewTarget?.projectId ?? projectId}
                    buildId={previewTarget?.buildId ?? null}
                  />
                )}
              </PreviewToolbarSlotProvider>
            ),
          },
        ] satisfies DockablePanelSpec[]}
      />

      {watchToast && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-foreground px-3 py-1 text-xs text-background shadow-lg"
        >
          {watchToast}
        </div>
      )}
    </div>
  );
}
