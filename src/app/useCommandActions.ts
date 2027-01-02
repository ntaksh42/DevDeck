import type { CommandPaletteAction } from "@/components/CommandPalette";
import type { QuickPipeline } from "@/features/pipelines/quickPipelinesStorage";
import { toggleKeyHints } from "@/lib/keyHints";
import { resetLayoutWidths } from "@/lib/layoutReset";
import { resolveKeybindings } from "@/lib/keybindings";

export interface UseCommandActionsParams {
  organizationsLength: number;
  syncPending: boolean;
  readOnlyMode: boolean;
  quickPipelines: QuickPipeline[];
  syncAll: () => void;
  refreshCurrentView: () => void;
  runQuickPipeline: (pipeline: QuickPipeline) => void;
  openHelp: () => void;
}

/** The commands offered on every screen, listed below the screen's own. */
export function useCommandActions({
  organizationsLength,
  syncPending,
  readOnlyMode,
  quickPipelines,
  syncAll,
  refreshCurrentView,
  runQuickPipeline,
  openHelp,
}: UseCommandActionsParams): CommandPaletteAction[] {
  const keys = resolveKeybindings();

  return [
    {
      disabled: organizationsLength === 0 || syncPending,
      group: "General",
      id: "general.sync",
      keywords: ["refresh"],
      label: "Sync now",
      run: syncAll,
      shortcut: keys.syncNow,
    },
    {
      disabled: organizationsLength === 0 || syncPending,
      group: "General",
      id: "general.refreshCurrentView",
      keywords: ["refresh", "current", "sync"],
      label: "Refresh current view",
      run: refreshCurrentView,
      shortcut: keys.refreshCurrentView,
    },
    {
      group: "General",
      id: "general.shortcuts",
      keywords: ["keyboard", "help"],
      label: "Show keyboard shortcuts",
      run: openHelp,
      shortcut: keys.help,
    },
    {
      group: "General",
      id: "general.keyHints",
      keywords: ["bar", "bottom", "shortcut"],
      label: "Show / hide key hints",
      run: toggleKeyHints,
      shortcut: keys.toggleKeyHints,
    },
    {
      group: "General",
      id: "general.resetLayoutWidths",
      keywords: ["layout", "width", "sidebar", "preview", "column", "reset", "default", "dock", "panel", "tab"],
      label: "Reset layout widths",
      run: resetLayoutWidths,
    },
    ...quickPipelines.map<CommandPaletteAction>((pipeline) => ({
      disabled: readOnlyMode,
      group: "Quick Pipelines",
      id: `pipeline.run.${pipeline.id}`,
      keywords: ["pipeline", "build", "run", "trigger", pipeline.definitionName],
      label: `Run: ${pipeline.name}`,
      run: () => {
        runQuickPipeline(pipeline);
      },
    })),
  ];
}
