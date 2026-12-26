import { useEffect, useMemo, useRef, useState } from "react";
import { HeaderToolbarPortal } from "@/components/HeaderToolbarSlot";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Play, Plus } from "lucide-react";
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
import { focusPipelineBoard, NO_RUN_FILTERS, type PipelineRunFilters } from "./pipelineBoard";
import { PipelineApprovalsPanel } from "./PipelineApprovalsPanel";
import { PipelineDefinitionPanel } from "./PipelineDefinitionPanel";
import { PipelineFilterBar } from "./PipelineFilterBar";
import { PipelineQueuePopover } from "./PipelineQueuePopover";
import { PipelineRunDetailPanel } from "./PipelineRunDetailPanel";
import { type BoardTarget, PipelineSubscriptionsBoard } from "./PipelineSubscriptionsBoard";
import { type PipelinePreviewTab, PipelinePreviewTabs } from "./PipelinePreviewTabs";
import type { RunSelection } from "./PipelineRunsGrid";
import { PipelineWatchSuggestions } from "./PipelineWatchSuggestions";
import {
  addSubscription,
  isSubscribed,
  loadPipelineSubscriptions,
  MAX_SUBSCRIPTIONS,
  type PipelineSubscription,
  removeSubscription,
  savePipelineSubscriptions,
  subscriptionKey,
} from "./pipelineSubscriptionsStorage";
import { useQueueRunForm } from "./useQueueRunForm";
import { useRunRequest } from "./useRunRequest";

export { toSourceBranchRef } from "./useQueueRunForm";

const DEFAULT_PIPELINE_PREVIEW_WIDTH = 460;
const MIN_PIPELINE_PREVIEW_WIDTH = 320;
const MAX_PIPELINE_PREVIEW_WIDTH = 8192;
const PIPELINE_PREVIEW_WIDTH_STORAGE_KEY = "azdodeck:layout:pipelinePreviewWidth";

/** `runRequest`: a run to show, opened from another view. */
export function PipelinesView({ runRequest = null, onRunRequestHandled }: { runRequest?: RunSelection | null; onRunRequestHandled?: () => void }) {
  const selectedOrganizationId = useActiveOrganizationId();
  const [projectId, setProjectId] = useState("");
  // Run shown in the detail panel, chosen from a pipeline's run history
  // (possibly in another project). Focusing a pipeline clears it so the
  // preview follows that pipeline's latest run again.
  const [detailTarget, setDetailTarget] = useState<RunSelection | null>(null);
  // The pipeline Queue run / Watch / Definition act on: the one focused on the board.
  const [target, setTarget] = useState<BoardTarget | null>(null);
  // A pipeline picked in the header that is not watched, shown first on the board.
  const [tempSub, setTempSub] = useState<PipelineSubscription | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ key: string; nonce: number } | null>(null);
  const [previewTab, setPreviewTab] = useState<PipelinePreviewTab>("run");
  const [subscriptions, setSubscriptions] = useState<PipelineSubscription[]>(() =>
    loadPipelineSubscriptions(),
  );
  const [watchToast, setWatchToast] = useState<string | null>(null);
  const [filters, setFilters] = useState<PipelineRunFilters>(NO_RUN_FILTERS);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const queueButtonRef = useRef<HTMLButtonElement | null>(null);
  const queueOpenerRef = useRef<HTMLElement | null>(null);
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
  // definitions without manual setup and never queries a previous connection's id.
  useEffect(() => {
    if (projectOptions.length === 0) return;
    if (!projectOptions.some((project) => project.id === projectId)) {
      setProjectId(projectOptions[0].id);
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
    refetchInterval: 60_000,
  });
  usePublishAgentListScope(
    approvalsQuery.data?.length ? approvalsAgentList(approvalsQuery.data, selectedProject?.name) : null,
  );
  const approvalMutation = useMutation({
    mutationFn: updatePipelineApproval,
    // Pending until the list is fetched again, so a decided request cannot be decided twice.
    onSuccess: (_data, approvalTarget) =>
      queryClient.invalidateQueries({
        queryKey: ["pipelineApprovals", approvalTarget.organizationId, approvalTarget.projectId],
      }),
  });
  const approvalCount = approvalsQuery.data?.length ?? 0;
  // Close with the last request; left open, the list would pop up and take the
  // focus by itself when a poll brings the next one.
  useEffect(() => {
    if (approvalCount > 0 || !approvalsOpen) return;
    setApprovalsOpen(false);
    if (document.activeElement === document.body) focusPipelineBoard();
  }, [approvalCount, approvalsOpen]);
  // A failed approval belongs to the project it was made in.
  useEffect(() => {
    approvalMutation.reset();
  }, [selectedOrganizationId, projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendingApprovalId = approvalMutation.isPending
    ? (approvalMutation.variables?.approvalId ?? null)
    : null;

  const projectSelectOptions = useMemo(
    () => projectOptions.map((project) => ({ value: project.id, label: project.name })),
    [projectOptions],
  );
  const definitionSelectOptions = useMemo(
    () =>
      definitionOptions.map((definition) => ({ value: String(definition.id), label: definition.name })),
    [definitionOptions],
  );

  const targetSub = target?.sub ?? null;
  const targetIsWatched =
    !!targetSub &&
    isSubscribed(subscriptions, targetSub.organizationId, targetSub.projectId, targetSub.definitionId);
  const focusedLatest = target?.latest;
  const previewTarget: RunSelection | null =
    detailTarget ??
    (focusedLatest && targetSub
      ? {
          organizationId: focusedLatest.organizationId,
          projectId: focusedLatest.projectId,
          definitionId: targetSub.definitionId,
          buildId: focusedLatest.buildId,
        }
      : null);

  function persistSubscriptions(next: PipelineSubscription[]) {
    setSubscriptions(next);
    savePipelineSubscriptions(next);
  }

  // Adds pipelines in order; a full watch list stops the batch with a toast.
  function addWatches(candidates: PipelineSubscription[]) {
    let next = subscriptions;
    for (const candidate of candidates) {
      const result = addSubscription(next, candidate);
      if (result.status === "limit") {
        setWatchToast(`Watch limit reached (${MAX_SUBSCRIPTIONS}). Remove one to add another.`);
        window.setTimeout(() => setWatchToast(null), 3000);
        break;
      }
      next = result.subscriptions;
    }
    if (next !== subscriptions) persistSubscriptions(next);
  }

  function projectSubscription(definition: { id: number; name: string }): PipelineSubscription | null {
    if (!selectedProject) return null;
    return {
      organizationId: selectedOrganizationId,
      projectId,
      projectName: selectedProject.name,
      definitionId: definition.id,
      definitionName: definition.name,
    };
  }

  function removePipeline(sub: PipelineSubscription, isTemp: boolean) {
    if (isTemp) {
      setTempSub(null);
    } else {
      persistSubscriptions(removeSubscription(subscriptions, sub.organizationId, sub.projectId, sub.definitionId));
    }
    // Clear the detail panel only if it shows a run of the exact pipeline removed.
    if (detailTarget?.projectId === sub.projectId && detailTarget?.definitionId === sub.definitionId) {
      setDetailTarget(null);
    }
  }

  function handleToggleWatch() {
    if (!targetSub) return;
    if (targetIsWatched) {
      removePipeline(targetSub, false);
      return;
    }
    addWatches([targetSub]);
    setTempSub(null);
  }

  // Picking a pipeline in the header focuses its row; an unwatched one appears first as a temporary row.
  function pickPipeline(value: string) {
    const definition = definitionOptions.find((option) => String(option.id) === value);
    const sub = definition ? projectSubscription(definition) : null;
    if (!sub) return;
    if (!isSubscribed(subscriptions, sub.organizationId, sub.projectId, sub.definitionId)) setTempSub(sub);
    setFocusRequest((current) => ({
      key: subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId),
      nonce: (current?.nonce ?? 0) + 1,
    }));
  }

  const canQueue = !!targetSub;
  const queueForm = useQueueRunForm({
    organizationId: selectedOrganizationId,
    projectId: targetSub?.projectId ?? "",
    definitionId: targetSub?.definitionId ?? null,
    canQueue,
    definitionName: targetSub?.definitionName,
  });
  const { queueOpen, setQueueOpen, setQueueBranch, setQueueError, setQueueParams, setQueueParamValues, queueNotice, setQueueNotice } =
    queueForm;

  function openQueue() {
    if (!canQueue) return;
    const active = document.activeElement;
    queueOpenerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setQueueError(null);
    setQueueOpen(true);
  }

  // When the queue popover closes (Esc, Cancel, or after queueing) focus would
  // fall to <body>; hand it back to what opened it (the pipeline row for Q, or
  // the Queue run button). A click elsewhere has already moved focus, so that
  // case is left alone.
  useEffect(() => {
    if (!queueOpen && queueWasOpenRef.current) {
      const active = document.activeElement;
      if (!active || active === document.body) {
        const opener = queueOpenerRef.current;
        (opener?.isConnected ? opener : queueButtonRef.current)?.focus();
      }
    }
    queueWasOpenRef.current = queueOpen;
  }, [queueOpen]);

  useEffect(() => {
    setDetailTarget(null);
    setTempSub(null);
    setQueueNotice(null);
  }, [selectedOrganizationId]); // eslint-disable-line react-hooks/exhaustive-deps

  useRunRequest(runRequest, (run) => {
    setDetailTarget(run);
    setPreviewTab("run");
  }, onRunRequestHandled);

  // Drafts belong to the pipeline they were opened for.
  const targetKey = targetSub ? subscriptionKey(targetSub.organizationId, targetSub.projectId, targetSub.definitionId) : "";
  useEffect(() => {
    setQueueOpen(false);
    setQueueError(null);
    setQueueParams("");
    setQueueParamValues({});
    setQueueBranch(null);
  }, [selectedOrganizationId, targetKey, setQueueOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const targetLabel = targetSub?.definitionName ?? "";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* The project / pipeline pickers live in the header next to the
          breadcrumb, so the list starts at the same height as other views. */}
      <HeaderToolbarPortal>
      <div className="relative flex min-w-0 flex-1 items-center">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="w-44 shrink xl:w-52">
            <FilterableSelect
              ariaLabel="Project"
              value={projectId}
              options={projectSelectOptions}
              disabled={projectsQuery.isLoading || projectOptions.length === 0}
              placeholder={projectOptions.length === 0 ? "No projects" : "Select a project"}
              onChange={(next) => setProjectId(next)}
            />
          </div>

          <div className="w-44 shrink xl:w-52">
            <FilterableSelect
              ariaLabel="Pipeline"
              value={targetSub && targetSub.projectId === projectId ? String(targetSub.definitionId) : ""}
              options={definitionSelectOptions}
              disabled={definitionsQuery.isLoading || definitionOptions.length === 0}
              placeholder="Find a pipeline"
              onChange={pickPipeline}
            />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleToggleWatch}
              disabled={!targetSub}
              title={
                !targetSub
                  ? "Focus or pick a pipeline to watch it"
                  : targetIsWatched
                    ? `Stop watching ${targetLabel} (W)`
                    : `Watch ${targetLabel} (W)`
              }
              aria-pressed={targetIsWatched}
              aria-label={targetIsWatched ? "Watching" : "Watch"}
              aria-description={targetLabel || undefined}
              aria-keyshortcuts="W"
              className={`flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                targetIsWatched
                  ? "border-success/40 bg-card text-success"
                  : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              {targetIsWatched ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden xl:inline">{targetIsWatched ? "Watching" : "Watch"}</span>
            </button>
            <button
              ref={queueButtonRef}
              type="button"
              data-queue-trigger="true"
              onClick={() => (queueOpen ? setQueueOpen(false) : openQueue())}
              disabled={!canQueue}
              aria-expanded={queueOpen}
              aria-haspopup="dialog"
              aria-label="Queue run"
              aria-description={targetLabel || undefined}
              aria-keyshortcuts="Q"
              title={canQueue ? `Queue a new run of ${targetLabel} (Q)` : "Focus or pick a pipeline to queue a run"}
              className="flex h-7 min-w-0 items-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Queue run</span>
              {targetLabel ? (
                <span aria-hidden="true" className="hidden max-w-[7rem] truncate font-semibold text-foreground xl:inline 2xl:max-w-[10rem]">
                  {targetLabel}
                </span>
              ) : null}
            </button>
          </div>
        </div>

        {queueOpen && canQueue ? (
          <PipelineQueuePopover
            form={queueForm}
            definitionName={targetSub?.definitionName}
            onClose={() => setQueueOpen(false)}
          />
        ) : null}
      </div>
      </HeaderToolbarPortal>
      {projectId && (approvalCount > 0 || approvalMutation.isError) ? (
        <div className="shrink-0 px-2 pt-1">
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
        </div>
      ) : null}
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
                tempSubscription={tempSub}
                focusRequest={focusRequest}
                shownKey={detailTarget && subscriptionKey(detailTarget.organizationId, detailTarget.projectId, detailTarget.definitionId)}
                selectedBuildId={detailTarget?.buildId ?? null}
                filters={filters}
                approvalCount={approvalCount}
                approvalsOpen={approvalsOpen}
                toolbarSlot={boardToolbar.element}
                holdTarget={queueOpen || previewTab === "definition"}
                onToggleApprovals={() => setApprovalsOpen((open) => !open)}
                emptyContent={
                  <PipelineWatchSuggestions
                    projectName={selectedProject?.name ?? null}
                    definitions={definitionOptions}
                    onWatch={(id) => {
                      const definition = definitionOptions.find((option) => option.id === id);
                      const sub = definition ? projectSubscription(definition) : null;
                      if (sub) addWatches([sub]);
                    }}
                    onWatchAll={() =>
                      addWatches(definitionOptions.flatMap((definition) => projectSubscription(definition) ?? []))
                    }
                  />
                }
                onSelectRun={(selection) => {
                  setDetailTarget(selection);
                  setPreviewTab("run");
                }}
                onTargetChange={setTarget}
                onFocusPipeline={() => setDetailTarget(null)}
                onRemove={removePipeline}
                onQueue={openQueue}
                onToggleWatch={handleToggleWatch}
                onShowDefinition={() => setPreviewTab((tab) => (tab === "definition" ? "run" : "definition"))}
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
            headerActions: (
              <div className="flex h-full min-w-0 items-center gap-1">
                <PipelinePreviewTabs active={previewTab} disabled={!targetSub} onChange={setPreviewTab} />
                {previewToolbar.slot}
              </div>
            ),
            content: (
              <PreviewToolbarSlotProvider value={previewToolbar.element}>
                {previewTab === "definition" && targetSub ? (
                  <PipelineDefinitionPanel
                    organizationId={targetSub.organizationId}
                    projectId={targetSub.projectId}
                    definitionId={targetSub.definitionId}
                    definitionName={targetSub.definitionName}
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
