import type { QueryClient } from "@tanstack/react-query";
import { type SyncScope } from "@/lib/azdoCommands";
import { workItemQueryKeys } from "@/features/work-items/queryKeys";
import { normalizeKey, type KeybindingMap } from "@/lib/keybindings";
import { GOTO_BINDING_VIEWS } from "./types";
import type { View, PaletteSearchKind } from "./types";

export function invalidateSyncedDataQueries(
  queryClient: QueryClient,
  scopes: SyncScope[] = ["all"],
  // `false` joins a refetch that is already running instead of starting it over
  // (an IPC call cannot be cancelled, so a restart sends its API requests twice).
  { cancelRefetch = true }: { cancelRefetch?: boolean } = {},
): void {
  // While the window is hidden, mark queries stale without refetching; they
  // refetch automatically when the window regains focus.
  const refetchType =
    document.visibilityState === "hidden" ? ("none" as const) : ("active" as const);
  const invalidate = (queryKey: readonly unknown[]) =>
    void queryClient.invalidateQueries({ queryKey, refetchType }, { cancelRefetch });
  invalidate(["syncStates"]);
  const scopeSet = new Set(scopes);
  const all = scopeSet.has("all");
  const hot = scopeSet.has("hot");
  // The sync revives snoozes that ran out; the grids also hide rows by this
  // list, so a stale copy would keep a revived item hidden.
  if (all || hot || scopeSet.has("myReviews") || scopeSet.has("myWorkItems")) {
    invalidate(["snoozedItems"]);
    // An Inbox item whose snooze ran out counts as open again at read time;
    // nothing else announces it, so re-read the Inbox with each sync.
    invalidate(["actionInbox"]);
  }
  if (all || hot || scopeSet.has("myReviews")) {
    invalidate(["myReviews"]);
    // The same PR sync fills the cache My Pull Requests reads.
    invalidate(["myCreatedPullRequests"]);
    // Keep any currently open PR preview, commits, linked work items, and changed-file count fresh.
    invalidate(["prReview"]);
    invalidate(["prCommits"]);
    invalidate(["prWorkItems"]);
    invalidate(["pullRequestChanges"]);
    invalidate(["reviewResultPreview"]);
  }
  if (all || hot || scopeSet.has("myWorkItems")) {
    invalidate(workItemQueryKeys.myItemsRoot());
    invalidate(workItemQueryKeys.followsRoot());
    invalidate(workItemQueryKeys.queryViewRoot());
    invalidate(workItemQueryKeys.queryCountRoot());
    invalidate(workItemQueryKeys.previewRoot());
    invalidate(workItemQueryKeys.updatesRoot());
    invalidate(["inboxWorkItem"]);
    invalidate(["workItemResultPreview"]);
  }
}

/** The caches a sync scope covers. */
export function invalidationScopesForSyncScope(scope: SyncScope = "all"): SyncScope[] {
  return scope === "hot" || scope === "all" ? ["myReviews", "myWorkItems"] : [scope];
}

export function parsePaletteSearch(text: string): { kind: PaletteSearchKind | null; query: string } {
  // ">" lists commands and destinations only, which the palette filters itself.
  if (text.trimStart().startsWith(">")) return { kind: "commands", query: "" };
  const unsent = /^unsent:\s*(.*)$/i.exec(text.trim());
  if (unsent) return { kind: "unsent", query: unsent[1] };
  // `wiki` must precede `wi` in the alternation so the longer prefix wins.
  const match = /^(wiki|wi|pr|inbox):\s*(.*)$/i.exec(text.trim());
  if (match) {
    const prefix = match[1].toLowerCase();
    const kind: PaletteSearchKind =
      prefix === "wi"
        ? "workItems"
        : prefix === "wiki"
          ? "wiki"
          : prefix === "inbox"
            ? "inbox"
            : "pullRequests";
    return { kind, query: match[2].trim().replace(/^#(?=\d+$)/, "") };
  }
  return { kind: null, query: text.trim().replace(/^#(?=\d+$)/, "") };
}

// Resolves the second-key -> view lookup for the goto chain from the current
// keybinding map (normalized to upper-case single keys).
export function gotoViewMapFromKeybindings(keybindings: KeybindingMap): Record<string, View> {
  const map: Record<string, View> = {};
  for (const [id, view] of Object.entries(GOTO_BINDING_VIEWS) as [
    keyof typeof GOTO_BINDING_VIEWS,
    View,
  ][]) {
    const key = normalizeKey(keybindings[id]);
    if (key) map[key] = view;
  }
  return map;
}

export function dispatchWorkItemCommand(command: string): void {
  window.dispatchEvent(new CustomEvent(`azdodeck:work-items:${command}`));
}
