import type { CommandPaletteAction } from "@/components/CommandPalette";
import type { QuickPipeline } from "@/features/pipelines/quickPipelinesStorage";
import {
  focusWorkItemCommentInput,
  focusFilterInput,
  focusPrimaryGrid,
  focusPrimaryPreview,
  revealCommentPanel,
} from "@/lib/utils";
import type { WorkItemQueryView } from "@/features/work-items/workItemViewsStorage";
import { resetLayoutWidths } from "@/lib/layoutReset";
import { resolveKeybindings } from "@/lib/keybindings";
import { dispatchWorkItemCommand } from "./appHelpers";
import type { View } from "./types";

/** Opens one of the preview's editors, first bringing the preview up when it is folded or behind a tab. */
function openWorkItemEditor(command: Parameters<typeof dispatchWorkItemCommand>[0]) {
  const open = () => dispatchWorkItemCommand(command);
  if (!revealCommentPanel("preview", open)) open();
}

export interface UseCommandActionsParams {
  activeView: View;
  organizationsLength: number;
  syncPending: boolean;
  readOnlyMode: boolean;
  quickPipelines: QuickPipeline[];
  setView: (view: View) => void;
  syncAll: () => void;
  refreshCurrentView: () => void;
  runQuickPipeline: (pipeline: QuickPipeline) => void;
  /** False when the connection has no saved queries (GitHub). */
  workItemViewsEnabled: boolean;
  workItemViews: WorkItemQueryView[];
  openWorkItemView: (id: string) => void;
  openHelp: () => void;
}

export function useCommandActions({
  activeView,
  organizationsLength,
  syncPending,
  readOnlyMode,
  quickPipelines,
  setView,
  syncAll,
  refreshCurrentView,
  runQuickPipeline,
  workItemViewsEnabled,
  workItemViews,
  openWorkItemView,
  openHelp,
}: UseCommandActionsParams): CommandPaletteAction[] {
  const isWorkItemView =
    activeView === "myWorkItems" ||
    activeView === "workItemViews";
  const keys = resolveKeybindings();
  const gotoHint = (id: keyof typeof keys) =>
    keys[id] ? `${keys.gotoLeader} ${keys[id]}` : undefined;

  return [
    ...(workItemViewsEnabled ? workItemViews : []).map<CommandPaletteAction>((view) => ({
      disabled: organizationsLength === 0,
      group: "Go to",
      // Pinned views are the ones in daily use; the rest come up by name.
      typedOnly: !view.pinned,
      id: `view.${view.id}`,
      label: view.name,
      detail: "Work Item View",
      run: () => openWorkItemView(view.id),
    })),
    {
      disabled: organizationsLength === 0,
      group: "Go to",
      id: "nav.inbox",
      keywords: ["mention", "reply", "action", "todo"],
      label: "Go to Inbox",
      run: () => setView("inbox"),
      shortcut: gotoHint("gotoInbox"),
    },
    {
      disabled: organizationsLength === 0,
      group: "Go to",
      id: "nav.search",
      keywords: ["find", "search", "pull request", "work item", "wiki", "code"],
      label: "Go to Search",
      run: () => setView("search"),
      shortcut: keys.openSearch,
    },
    {
      disabled: organizationsLength === 0,
      group: "Go to",
      id: "nav.myReviews",
      keywords: ["pull request", "review"],
      label: "Go to My Reviews",
      run: () => setView("myReviews"),
      shortcut: gotoHint("gotoMyReviews"),
    },
    {
      disabled: organizationsLength === 0,
      group: "Go to",
      id: "nav.myPullRequests",
      keywords: ["pull request", "authored", "mine"],
      label: "Go to My Pull Requests",
      shortcut: gotoHint("gotoMyPullRequests"),
      run: () => setView("myPullRequests"),
    },
    {
      disabled: organizationsLength === 0,
      group: "Go to",
      id: "nav.myWorkItems",
      keywords: ["work item", "assigned"],
      label: "Go to My Work Items",
      run: () => setView("myWorkItems"),
      shortcut: gotoHint("gotoMyWorkItems"),
    },
    ...(workItemViewsEnabled ? [{
      disabled: organizationsLength === 0,
      group: "Go to",
      id: "nav.workItemViews",
      keywords: ["wiql", "query", "saved"],
      label: "Go to Work Item Views",
      run: () => setView("workItemViews"),
      shortcut: gotoHint("gotoWorkItemViews"),
    }] : []),
    {
      disabled: organizationsLength === 0,
      group: "Go to",
      id: "nav.pipelines",
      keywords: ["build", "ci", "pipeline"],
      label: "Go to Pipelines",
      run: () => setView("pipelines"),
      shortcut: gotoHint("gotoPipelines"),
    },
    {
      group: "Go to",
      id: "nav.settings",
      keywords: ["option", "preferences"],
      label: "Go to Settings",
      run: () => setView("settings"),
      shortcut: keys.openSettings,
    },
    {
      group: "Focus",
      typedOnly: true,
      id: "focus.filter",
      keywords: ["search", "find"],
      label: "Focus filter",
      run: () => {
        focusFilterInput();
      },
      shortcut: keys.focusFilter,
    },
    {
      group: "Focus",
      typedOnly: true,
      id: "focus.grid",
      keywords: ["list", "table", "rows"],
      label: "Focus grid",
      run: focusPrimaryGrid,
      shortcut: keys.focusGrid,
    },
    {
      group: "Focus",
      typedOnly: true,
      id: "focus.preview",
      keywords: ["details", "pane"],
      label: "Focus preview",
      run: focusPrimaryPreview,
      shortcut: keys.focusPreview,
    },
    {
      group: "Focus",
      typedOnly: true,
      id: "focus.comment",
      keywords: ["work item", "discussion"],
      label: "Focus work item comment",
      run: () => {
        if (!focusWorkItemCommentInput()) dispatchWorkItemCommand("focus-comment");
      },
      shortcut: "M",
    },
    {
      disabled: !isWorkItemView,
      group: "Work Items",
      typedOnly: true,
      id: "wi.state",
      keywords: ["status", "transition"],
      label: "Change selected work item state",
      run: () => openWorkItemEditor("open-state"),
      shortcut: "S",
    },
    {
      disabled: !isWorkItemView,
      group: "Work Items",
      typedOnly: true,
      id: "wi.assignee",
      keywords: ["assign", "owner"],
      label: "Change selected work item assignee",
      run: () => openWorkItemEditor("open-assignee"),
      shortcut: "A",
    },
    {
      disabled: !isWorkItemView,
      group: "Work Items",
      typedOnly: true,
      id: "wi.priority",
      keywords: ["prio"],
      label: "Change selected work item priority",
      run: () => openWorkItemEditor("open-priority"),
      shortcut: "P",
    },
    {
      disabled: !isWorkItemView,
      group: "Work Items",
      typedOnly: true,
      id: "wi.customField",
      keywords: ["custom", "field", "edit"],
      label: "Change selected work item custom field",
      run: () => openWorkItemEditor("open-field"),
      shortcut: "F",
    },
    {
      disabled: !isWorkItemView,
      group: "Work Items",
      typedOnly: true,
      id: "wi.postComment",
      keywords: ["submit", "discussion"],
      label: "Post work item comment",
      run: () => dispatchWorkItemCommand("post-comment"),
      shortcut: "Ctrl+Enter",
    },
    {
      disabled: !isWorkItemView,
      group: "Work Items",
      typedOnly: true,
      id: "wi.applyStaged",
      keywords: ["save", "pending", "apply"],
      label: "Apply pending work item changes",
      run: () => dispatchWorkItemCommand("apply-staged"),
      shortcut: keys.applyStaged,
    },
    {
      disabled: organizationsLength === 0 || syncPending,
      group: "General",
      typedOnly: true,
      id: "general.sync",
      keywords: ["refresh"],
      label: "Sync now",
      run: syncAll,
      shortcut: keys.syncNow,
    },
    {
      disabled: organizationsLength === 0 || syncPending,
      group: "General",
      typedOnly: true,
      id: "general.refreshCurrentView",
      keywords: ["refresh", "current", "sync"],
      label: "Refresh current view",
      run: refreshCurrentView,
      shortcut: keys.refreshCurrentView,
    },
    {
      group: "General",
      typedOnly: true,
      id: "general.shortcuts",
      keywords: ["keyboard", "help"],
      label: "Show keyboard shortcuts",
      run: () => openHelp(),
      shortcut: keys.help,
    },
    {
      group: "General",
      typedOnly: true,
      id: "general.resetLayoutWidths",
      keywords: ["layout", "width", "sidebar", "preview", "column", "reset", "default", "dock", "panel", "tab"],
      label: "Reset layout widths",
      run: resetLayoutWidths,
    },
    ...quickPipelines.map<CommandPaletteAction>((pipeline) => ({
      disabled: readOnlyMode,
      group: "Pipelines",
      typedOnly: true,
      id: `pipeline.run.${pipeline.id}`,
      keywords: ["pipeline", "build", "run", "trigger", pipeline.definitionName],
      label: readOnlyMode
        ? `Run: ${pipeline.name} (read-only)`
        : `Run: ${pipeline.name}`,
      run: () => {
        runQuickPipeline(pipeline);
      },
    })),
  ];
}
