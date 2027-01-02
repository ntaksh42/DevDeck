import { useEffect, useMemo, useState } from "react";
import { HeaderToolbarPortal } from "@/components/HeaderToolbarSlot";
import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import {
  commandErrorMessage,
  listPipelineDefinitions,
  listPipelineProjects,
} from "@/lib/azdoCommands";
import { useActiveOrganizationId } from "@/lib/useActiveConnection";
import { DockableWorkspace, type DockablePanelSpec } from "@/components/DockableWorkspace";
import { usePublishAgentListScope } from "@/components/agent/agentListScope";
import { approvalsAgentList } from "./pipelineAgent";
import { PreviewToolbarSlotProvider, usePreviewToolbarSlot } from "@/components/PreviewToolbarSlot";
import { focusPipelineBoard, NO_RUN_FILTERS, type PipelineRunFilters } from "./pipelineBoard";
import { PipelineAddPopover } from "./PipelineAddPopover";
import { PipelineApprovalsPanel } from "./PipelineApprovalsPanel";
import { PipelineDefinitionPanel } from "./PipelineDefinitionPanel";
import { PipelineFilterBar } from "./PipelineFilterBar";
import { PipelineQueuePopover } from "./PipelineQueuePopover";
import { PipelineRunDetailPanel } from "./PipelineRunDetailPanel";
import { type BoardTarget, PipelineSubscriptionsBoard } from "./PipelineSubscriptionsBoard";
import { type PipelinePreviewTab, PipelinePreviewTabs } from "./PipelinePreviewTabs";
import type { RunSelection } from "./PipelineRunsGrid";
import { revealPane } from "@/lib/utils";
import { PipelineWatchSuggestions } from "./PipelineWatchSuggestions";
import {
  addSubscription,
  isSubscribed,
  loadPipelineSubscriptions,
  MAX_SUBSCRIPTIONS,
  type PipelineSubscription,
  removeSubscription,
  savePipelineSubscriptions,
  setSubscriptionBranch,
  subscriptionKey,
} from "./pipelineSubscriptionsStorage";
import { usePipelineApprovals } from "./usePipelineApprovals";
import { usePipelineQueue } from "./usePipelineQueue";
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
  // The pipeline Queue run / Definition act on: the one focused on the board.
  const [target, setTarget] = useState<BoardTarget | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ key: string; nonce: number } | null>(null);
  const [previewTab, setPreviewTab] = useState<PipelinePreviewTab>("run");
  const [subscriptions, setSubscriptions] = useState<PipelineSubscription[]>(() =>
    loadPipelineSubscriptions(),
  );
  const [watchToast, setWatchToast] = useState<string | null>(null);
  const [filters, setFilters] = useState<PipelineRunFilters>(NO_RUN_FILTERS);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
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

  const approvals = usePipelineApprovals({
    organizationId: selectedOrganizationId,
    subscriptions,
    selectedProject,
  });
  usePublishAgentListScope(
    approvals.approvals.length ? approvalsAgentList(approvals.approvals, selectedOrganizationId) : null,
  );
  const approvalCount = approvals.approvals.length;
  // Close with the last request; left open, the list would pop up and take the
  // focus by itself when a poll brings the next one.
  useEffect(() => {
    if (approvalCount > 0 || !approvalsOpen) return;
    setApprovalsOpen(false);
    if (document.activeElement === document.body) focusPipelineBoard();
  }, [approvalCount, approvalsOpen]);
  // A failed approval belongs to the connection it was made with.
  useEffect(() => {
    approvals.resetError();
  }, [selectedOrganizationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const projectSelectOptions = useMemo(
    () => projectOptions.map((project) => ({ value: project.id, label: project.name })),
    [projectOptions],
  );
  const definitionSelectOptions = useMemo(
    () =>
      definitionOptions.map((definition) => ({
        value: String(definition.id),
        label: definition.name,
        hint: isSubscribed(subscriptions, selectedOrganizationId, projectId, definition.id) ? "watched" : undefined,
      })),
    [definitionOptions, subscriptions, selectedOrganizationId, projectId],
  );

  const targetSub = target?.sub ?? null;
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
    let added = true;
    for (const candidate of candidates) {
      const result = addSubscription(next, candidate);
      if (result.status === "limit") {
        setWatchToast(`Watch limit reached (${MAX_SUBSCRIPTIONS}). Remove one to add another.`);
        window.setTimeout(() => setWatchToast(null), 3000);
        added = false;
        break;
      }
      next = result.subscriptions;
    }
    if (next !== subscriptions) persistSubscriptions(next);
    return added;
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

  function removePipeline(sub: PipelineSubscription) {
    persistSubscriptions(removeSubscription(subscriptions, sub.organizationId, sub.projectId, sub.definitionId));
    // Clear the detail panel only if it shows a run of the exact pipeline removed.
    if (detailTarget?.projectId === sub.projectId && detailTarget?.definitionId === sub.definitionId) {
      setDetailTarget(null);
    }
  }

  // "Add pipeline": watches the picked pipeline and focuses its row.
  function addPipeline(value: string) {
    const definition = definitionOptions.find((option) => String(option.id) === value);
    const sub = definition ? projectSubscription(definition) : null;
    if (!sub || !addWatches([sub])) return false;
    setFocusRequest((current) => ({
      key: subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId),
      nonce: (current?.nonce ?? 0) + 1,
    }));
    return true;
  }

  const queue = usePipelineQueue(selectedOrganizationId, targetSub);
  const { queueNotice, setQueueNotice } = queue.form;

  useEffect(() => {
    setDetailTarget(null);
    setQueueNotice(null);
  }, [selectedOrganizationId]); // eslint-disable-line react-hooks/exhaustive-deps

  useRunRequest(runRequest, (run) => {
    setDetailTarget(run);
    setPreviewTab("run");
  }, onRunRequestHandled);

  const targetLabel = targetSub?.definitionName ?? "";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* Adding a pipeline and Queue run live in the header next to the
          breadcrumb, so the list starts at the same height as other views. */}
      <HeaderToolbarPortal>
      <div className="relative flex min-w-0 flex-1 items-center">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <PipelineAddPopover
            projectId={projectId}
            projectOptions={projectSelectOptions}
            projectsLoading={projectsQuery.isLoading}
            onProjectChange={setProjectId}
            pipelineOptions={definitionSelectOptions}
            pipelinesLoading={definitionsQuery.isLoading}
            onPick={addPipeline}
          />
          <button
            ref={queue.buttonRef}
            type="button"
            data-queue-trigger="true"
            onClick={() => (queue.isOpen ? queue.close() : queue.open())}
            disabled={!targetSub}
            aria-expanded={queue.isOpen}
            aria-haspopup="dialog"
            aria-label="Queue run"
            aria-description={targetLabel || undefined}
            aria-keyshortcuts="Q"
            title={targetSub ? `Queue a new run of ${targetLabel} (Q)` : "Focus a pipeline to queue a run"}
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

        {queue.isOpen ? (
          <PipelineQueuePopover
            key={queue.form.opening}
            form={queue.form}
            definitionName={queue.name}
            onClose={queue.close}
          />
        ) : null}
      </div>
      </HeaderToolbarPortal>
      {approvalCount > 0 || approvals.error ? (
        <div className="shrink-0 px-2 pt-1">
          <PipelineApprovalsPanel
            approvals={approvals.approvals}
            pendingKey={approvals.pendingKey}
            error={approvals.error ? commandErrorMessage(approvals.error) : null}
            expanded={approvalsOpen}
            onExpandedChange={setApprovalsOpen}
            onDecide={approvals.decide}
            selectedProjectId={projectId}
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
                focusRequest={focusRequest}
                shownKey={detailTarget && subscriptionKey(detailTarget.organizationId, detailTarget.projectId, detailTarget.definitionId)}
                selectedBuildId={detailTarget?.buildId ?? null}
                filters={filters}
                toolbarSlot={boardToolbar.element}
                holdTarget={queue.isOpen || previewTab === "definition"}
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
                onQueue={queue.open}
                onSetBranch={(sub, branch) => persistSubscriptions(setSubscriptionBranch(subscriptions, sub, branch))}
                onShowDefinition={() => {
                  const opened = revealPane("preview");
                  setPreviewTab((tab) => (tab === "definition" && !opened ? "run" : "definition"));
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
                    onQueueLike={queue.openLike}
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
