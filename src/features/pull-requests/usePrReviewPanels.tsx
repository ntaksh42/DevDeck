import { usePublishAgentListScope, type AgentListScope } from "@/components/agent/agentListScope";
import { usePublishAgentSubject } from "@/components/agent/agentSubject";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { usePreviewZoom } from "@/lib/usePreviewZoom";
import type { DockablePanelSpec } from "@/components/DockableWorkspace";
import { noPrSelected, PrReviewPane } from "./PrReviewPane";
import { PrReviewToolbar } from "./PrReviewToolbar";
import { ResultTab } from "./PrSecondaryTabs";
import { LINKED_WORK_ITEMS_PANEL_ID, LinkedWorkItemsPanel } from "./LinkedWorkItemsPanel";
import { useHasResult } from "@/components/agent-notes/useResultPresence";
import { useAgentNoteSummary } from "@/components/agent-notes/useAgentNoteSummaries";

export { columnFilterNotes, prAgentList } from "./prAgentList";

/**
 * Builds the PR review tabs (Conversation/Result) as
 * flat `DockablePanelSpec` entries for the caller to place alongside its own
 * results grid in one `DockableWorkspace`.
 *
 * These used to live inside their own nested `DockableWorkspace` rendered as
 * a single "Preview" panel of the caller's grid -- a second dockview
 * instance inside a panel of the first. That nesting was fragile in the
 * desktop app: panel content could collapse to zero height (dockview's
 * `.dv-content-container` isn't itself a flex parent, so a root relying on
 * `flex-1` rather than `h-full` would render blank), and dragging a tab
 * inside the inner instance didn't reliably register. Flattening avoids
 * both -- there is exactly one dockview per screen.
 *
 * `anchor` (Conversation) has no `position`; the caller supplies one
 * (typically split to the right of its grid panel). `secondary` are already
 * positioned `within` the anchor's group as tabs, except the optional linked
 * Work Items pane, which is docked below the caller's `"grid"` panel as its own
 * always-visible group.
 */
export function usePrReviewPanels({
  selectedPr,
  maximized = false,
  onToggleMaximize,
  onOpenLinkedWorkItems,
  resultCommentRequest = 0,
  agentList,
}: {
  selectedPr: ReviewPullRequestSummary | null;
  /** The visible list, offered to the Agent panel as "This list". */
  agentList?: AgentListScope;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  /** When set, adds the linked Work Items tab and its header button. */
  onOpenLinkedWorkItems?: () => void;
  /** Bumped by R on the grid: the Result tab enters agent-note comment mode. */
  resultCommentRequest?: number;
}): { anchor: DockablePanelSpec; secondary: DockablePanelSpec[] } {
  const zoomState = usePreviewZoom();
  usePublishAgentListScope(agentList);
  usePublishAgentSubject(
    selectedPr
      ? {
          kind: "pull-request",
          id: selectedPr.pullRequestId,
          title: selectedPr.title,
          organizationId: selectedPr.organizationId,
          projectId: selectedPr.projectId,
          repositoryId: selectedPr.repositoryId,
          repositoryName: selectedPr.repositoryName,
          webUrl: selectedPr.webUrl,
        }
      : null,
  );

  const hasResult = useHasResult("pull-request", selectedPr?.pullRequestId);
  const noteSummary = useAgentNoteSummary("pull-request", selectedPr?.pullRequestId ?? -1);
  const resultTabTitle =
    noteSummary && noteSummary.needsYou > 0
      ? `Result (${noteSummary.needsYou}!)`
      : hasResult
        ? "Result •"
        : "Result";

  // Shared by every review tab: shown in the tab strip for whichever is active.
  const toolbar = (
    <PrReviewToolbar
      selectedPr={selectedPr}
      maximized={maximized}
      onToggleMaximize={onToggleMaximize}
      onOpenLinkedWorkItems={onOpenLinkedWorkItems}
      zoomState={zoomState}
    />
  );

  const anchor: DockablePanelSpec = {
    id: "review",
    title: "Conversation",
    headerActions: toolbar,
    content: <PrReviewPane selectedPr={selectedPr} zoomState={zoomState} />,
  };

  // Result stays included even without a configured folder since ResultTab
  // renders its own "not configured" empty state.
  const secondary: DockablePanelSpec[] = [
    {
      id: "result",
      title: resultTabTitle,
      fold: { label: "Result", showKey: "r" },
      headerActions: toolbar,
      content: (
        <PrReviewPane selectedPr={selectedPr} zoomState={zoomState}>
          {selectedPr ? <ResultTab selectedPr={selectedPr} commentModeRequest={resultCommentRequest} /> : null}
        </PrReviewPane>
      ),
      position: { relativeTo: "review", direction: "within" },
    },
    ...(onOpenLinkedWorkItems
      ? [
          {
            id: LINKED_WORK_ITEMS_PANEL_ID,
            title: "Work Items",
            // No PR header/zoom chrome: the PR header in the Conversation pane
            // already covers it. Docked below the caller's "grid" panel (not
            // below "review") so the Conversation group stays a direct child
            // of the horizontal split and keeps its width resize handle.
            content: !selectedPr ? noPrSelected : <LinkedWorkItemsPanel pr={selectedPr} />,
            position: { relativeTo: "grid", direction: "below" },
            initialHeight: 400,
            minHeight: 140,
          } satisfies DockablePanelSpec,
        ]
      : []),
  ];

  return { anchor, secondary };
}
