import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { navigateToSearch, navigateToWorkItem } from "@/lib/crossLinks";
import { listUnsentReviews } from "@/features/pull-requests/diff-review/reviewNotes";
import { openLinkedDiff } from "@/features/pull-requests/diff-review/openPrDiffReview";
import {
  listActionInboxItems,
  searchWiki,
  setActionInboxItemState,
  submitPullRequestVote,
  type Organization,
  type PullRequestSummary,
  type WorkItemSummary,
  commandErrorMessage,
} from "@/lib/azdoCommands";
import { openWikiPagePreview } from "@/features/wiki/wikiPreviewEvents";
import { pushToast } from "@/lib/toast";
import { isTauriRuntime } from "@/lib/runtime";
import { openExternalUrl } from "@/lib/openExternal";
import { useActiveOrganizationId } from "@/lib/useActiveConnection";
import { loadRecentPullRequests, recordRecentPullRequest } from "@/lib/recentItems";
import { formatPrNumber } from "@/lib/prNumber";
import { SNOOZE_PRESETS, presetToIso } from "@/lib/snoozePresets";
import type { CommandPaletteSearchItem } from "@/components/CommandPalette";
import { parsePaletteSearch } from "./appHelpers";
import { usePaletteItems } from "./usePaletteItems";
import type { PaletteItem } from "./paletteItems";
import { parsePaletteUrl } from "@/lib/paletteUrl";
import { paletteUrlItems } from "./paletteUrl";


export interface UsePaletteSearchResult {
  paletteSearchText: string;
  setPaletteSearchText: (text: string) => void;
  paletteSearchItems: CommandPaletteSearchItem[];
  paletteRecentItems: CommandPaletteSearchItem[];
  paletteSearchEnabled: boolean;
  searchAllQueryIsFetching: boolean;
  paletteSearchStatus: string;
  paletteSearchError: string | undefined;
  /** The last row: the same words in the Search view, which also covers closed pull requests. */
  paletteFallback: CommandPaletteSearchItem | undefined;
}

export function usePaletteSearch(
  commandPaletteOpen: boolean,
  organizations: Organization[],
  /** The palette lies over a dialog, which would stay in front of another view. */
  overDialog = false,
  /** Read-only validation mode hides actions that write to the server. */
  readOnly = false,
): UsePaletteSearchResult {
  const queryClient = useQueryClient();
  const [paletteSearchText, setPaletteSearchText] = useState("");
  const [debouncedPaletteSearchText, setDebouncedPaletteSearchText] = useState("");

  useEffect(() => {
    // Clear immediately when text is emptied (e.g. palette close) to avoid a
    // stale query firing on the next open.
    if (paletteSearchText === "") {
      setDebouncedPaletteSearchText("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedPaletteSearchText(paletteSearchText), 300);
    return () => window.clearTimeout(timer);
  }, [paletteSearchText]);

  const activeOrganizationId = useActiveOrganizationId();
  const paletteSearch = parsePaletteSearch(debouncedPaletteSearchText);
  // A pasted Azure DevOps link opens its item directly instead of being searched as text.
  const paletteUrl = useMemo(
    () => parsePaletteUrl(debouncedPaletteSearchText, organizations),
    [debouncedPaletteSearchText, organizations],
  );
  // Items answer to every keystroke; only Azure DevOps waits for typing to rest.
  const typed = parsePaletteSearch(paletteSearchText);
  const itemKind = typed.kind === "workItems" || typed.kind === "pullRequests" ? typed.kind : null;
  const itemsSearchable = organizations.length > 0 &&
    (typed.kind === null || itemKind !== null) && !/^https?:\/\//i.test(typed.query);
  const itemSearch = usePaletteItems({
    open: commandPaletteOpen,
    kind: itemKind,
    query: typed.query,
    liveQuery: paletteSearchText === debouncedPaletteSearchText ? paletteSearch.query : null,
    searchable: itemsSearchable,
  });
  // Wiki search hits the API, so it only runs behind the explicit `wiki:`
  // prefix — never on a generic palette query.
  const paletteWikiEnabled =
    commandPaletteOpen &&
    organizations.length > 0 &&
    paletteSearch.kind === "wiki" &&
    paletteSearch.query.length >= 2;

  // Wiki search targets the active connection (the palette has no org
  // selector), falling back to the first one until the active id has loaded.
  const paletteCodeOrgId = activeOrganizationId || organizations[0]?.id;
  const paletteWikiQuery = useQuery({
    queryKey: ["paletteWiki", paletteCodeOrgId, paletteSearch.query],
    queryFn: () => searchWiki({ organizationId: paletteCodeOrgId, query: paletteSearch.query }),
    enabled: paletteWikiEnabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    // Wiki search needs the optional Search extension; a failure is reported as
    // a single "unavailable" row instead of retrying.
    retry: false,
  });

  // Inbox rows are local (SQLite), so the `inbox:` list needs no minimum query
  // length; the text only narrows the Open items client-side.
  const paletteInboxEnabled =
    commandPaletteOpen && organizations.length > 0 && paletteSearch.kind === "inbox";
  const paletteInboxQuery = useQuery({
    queryKey: ["actionInbox", "palette"],
    queryFn: () => listActionInboxItems({ state: "open" }),
    enabled: paletteInboxEnabled,
    staleTime: 5_000,
  });

  // Work items open in the app-wide dialog, pull requests in the diff review.
  // Both read the item's own organization, so the active connection stays put.
  function openLinkedItem(
    kind: "workItems" | "pullRequests", query: string, organizationId: string,
    pullRequest?: PullRequestSummary, workItem?: WorkItemSummary,
  ): void {
    if (kind === "workItems") {
      navigateToWorkItem({ workItemId: Number(query), organizationId, item: workItem });
      return;
    }
    if (pullRequest) recordRecentPullRequest(pullRequest);
    openLinkedDiff({
      organizationId, repositoryId: pullRequest?.repositoryId, pullRequestId: Number(query),
    });
  }

  // Cast a review vote on a PR directly from the command palette (E-36). The
  // palette has no toast surface, so failures are logged; the resulting state
  // reflects in My Reviews, which is invalidated on success.
  const votePullRequest = useCallback(
    (pr: PullRequestSummary, vote: 10 | -10) => {
      void submitPullRequestVote({
        organizationId: pr.organizationId,
        projectId: pr.projectId,
        repositoryId: pr.repositoryId,
        pullRequestId: pr.pullRequestId,
        vote,
      })
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ["myReviews"] });
          // The palette's own rows come from this query; without it the voted
          // row keeps offering the same vote action and invites a double vote.
          void queryClient.invalidateQueries({ queryKey: ["searchAll"] });
        })
        .catch((error) => {
          console.error("Failed to submit pull request vote from palette", error);
          pushToast(`Vote failed: ${commandErrorMessage(error)}`);
        });
    },
    [queryClient],
  );

  // Done / Snooze straight from the palette. Failures are logged (no toast
  // surface here); the Inbox list and badge refresh through the invalidation.
  const changeInboxItem = useCallback(
    (id: number, state: "done" | "snoozed", snoozedUntil?: string) => {
      void setActionInboxItemState({ ids: [id], state, snoozedUntil })
        .then(() => queryClient.invalidateQueries({ queryKey: ["actionInbox"] }))
        .catch((error) => {
          console.error("Failed to update Inbox item from palette", error);
          pushToast(`Failed to update Inbox item: ${commandErrorMessage(error)}`);
        });
    },
    [queryClient],
  );

  const paletteSearchItems = useMemo<CommandPaletteSearchItem[]>(() => {
    if (paletteUrl) return paletteUrlItems(paletteUrl, openLinkedItem);
    const kind = paletteSearch.kind;
    const showOrg = organizations.length > 1;

    // Wiki is its own opt-in search; a hit opens an in-app page preview
    // (edits stay in the browser).
    if (kind === "wiki") {
      const wikiData = paletteWikiEnabled ? paletteWikiQuery.data : undefined;
      const wikiItems: CommandPaletteSearchItem[] = [];
      if (paletteWikiEnabled && paletteWikiQuery.isError) {
        wikiItems.push({
          id: "wiki:unavailable",
          group: "Wiki",
          label: "Wiki Search is unavailable",
          detail: "The extension may be disabled or the token lacks permission.",
          run: () => {},
        });
      }
      for (const hit of wikiData?.results ?? []) {
        wikiItems.push({
          id: `wiki:${hit.projectId}:${hit.wikiId}:${hit.pagePath}`,
          group: "Wiki",
          label: hit.pagePath,
          detail: `${hit.projectName} / ${hit.wikiName}`,
          run: () => openWikiPagePreview({ organizationId: paletteCodeOrgId, hit }),
          runAlt: () => {
            void openExternalUrl(hit.webUrl);
          },
        });
      }
      return wikiItems;
    }

    if (kind === "inbox") {
      const needle = paletteSearch.query.toLowerCase();
      const tomorrow = SNOOZE_PRESETS.find((preset) => preset.id === "tomorrow");
      const inboxItems: CommandPaletteSearchItem[] = [];
      for (const item of paletteInboxEnabled ? (paletteInboxQuery.data ?? []) : []) {
        const haystack = [item.title, item.repositoryName, item.author, item.snippet]
          .join(" ")
          .toLowerCase();
        if (needle && !haystack.includes(needle)) continue;
        const detail = [showOrg ? item.organizationId : null, item.repositoryName, item.author]
          .filter(Boolean)
          .join(" · ");
        // "CI" alone does not say what happened to it.
        const title = item.kind === "pipeline_failed" ? `${item.title} failed` : item.title;
        inboxItems.push({
          id: `inbox-done:${item.id}`,
          group: "Inbox",
          label: `Done — ${title}`,
          detail,
          run: () => changeInboxItem(item.id, "done"),
        });
        if (tomorrow) {
          inboxItems.push({
            id: `inbox-snooze:${item.id}`,
            group: "Inbox",
            label: `Snooze until tomorrow — ${title}`,
            detail,
            run: () => changeInboxItem(item.id, "snoozed", presetToIso(tomorrow)),
          });
        }
      }
      return inboxItems;
    }

    return [];
  }, [
    paletteSearch.kind,
    paletteSearch.query,
    changeInboxItem,
    paletteInboxEnabled,
    paletteInboxQuery.data,
    paletteWikiEnabled,
    paletteWikiQuery.data,
    paletteWikiQuery.isError,
    paletteCodeOrgId,
    paletteUrl,
    organizations.length,
  ]);

  const toRow = useCallback((item: PaletteItem, group: string): CommandPaletteSearchItem => ({
    id: item.key,
    group,
    label: `${item.kind === "workItems" ? `#${item.id}` : formatPrNumber(item.id)} ${item.title}`,
    detail: [item.place, item.person].filter(Boolean).join(" · ") || undefined,
    item: {
      kind: item.kind,
      number: item.kind === "workItems" ? `#${item.id}` : formatPrNumber(item.id),
      title: item.title,
      state: item.state,
      workItemType: item.workItemType,
    },
    run: () => openLinkedItem(item.kind, String(item.id), item.organizationId, item.pullRequest, item.workItem),
    runAlt: item.webUrl ? () => { void openExternalUrl(item.webUrl as string); } : undefined,
  }), []);

  const itemRows = useMemo(() => {
    const rows = itemSearch.items.map((item) => toRow(item, "Items"));
    // When the user explicitly filters to PRs, offer direct approve/reject
    // actions per result (E-36) so a review vote can be cast from the palette.
    if (itemKind !== "pullRequests" || readOnly) return rows;
    for (const { pullRequest: pr, state } of itemSearch.items) {
      if (!pr || (state !== "Active" && state !== "Draft")) continue;
      for (const [verb, vote] of [["Approve", 10], ["Reject", -10]] as const) {
        rows.push({
          id: `pr-${verb.toLowerCase()}:${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`,
          group: "Pull Request actions",
          label: `${verb} PR ${pr.pullRequestId} — ${pr.title}`,
          detail: pr.repositoryName,
          run: () => votePullRequest(pr, vote),
        });
      }
    }
    return rows;
  }, [itemSearch.items, itemKind, readOnly, toRow, votePullRequest]);

  const paletteRecentItems = useMemo(
    () => itemSearch.recentItems.map((item) => toRow(item, "Recent")),
    [itemSearch.recentItems, toRow],
  );

  const unsentMode = typed.kind === "unsent";
  const unsentRows: CommandPaletteSearchItem[] = [];
  if (commandPaletteOpen && activeOrganizationId && (unsentMode || !paletteSearchText.trim())) {
    const recent = loadRecentPullRequests();
    const github = organizations.find((org) => org.id === activeOrganizationId)?.providerKind === "github";
    const needle = typed.query.toLowerCase().replace(/^[!#](?=\d)/, "");
    for (const { count, title: savedTitle, ...target } of listUnsentReviews(activeOrganizationId)) {
      const title = savedTitle ?? recent.find((item) =>
        item.organizationId === target.organizationId && item.repositoryId === target.repositoryId &&
        item.pullRequestId === target.pullRequestId,
      )?.title ?? "";
      const number = formatPrNumber(target.pullRequestId);
      if (!String(target.pullRequestId).includes(needle) && !title.toLowerCase().includes(needle)) continue;
      unsentRows.push({
        id: `unsent:${target.repositoryId}:${target.pullRequestId}`,
        group: "Unsent reviews",
        label: [number, title].filter(Boolean).join(" "),
        detail: `${count} unsent`,
        run: () => openLinkedDiff({ ...target, resumeReview: true, github }),
      });
    }
  }
  const otherItems = paletteSearchText === debouncedPaletteSearchText ? paletteSearchItems : [];
  const settled = !itemSearch.pending || itemRows.length > 0;
  const paletteFallback: CommandPaletteSearchItem | undefined =
    itemSearch.searching && itemSearch.canSearchView && !overDialog && settled && !/^\d+$/.test(typed.query)
      ? {
          id: "search-view",
          group: "",
          label: `Search everywhere for “${typed.query}”`,
          detail: "includes closed pull requests",
          run: () => navigateToSearch({ query: typed.query, scope: itemKind ?? "all" }),
        }
      : undefined;

  return {
    paletteSearchText,
    setPaletteSearchText,
    paletteSearchItems: unsentMode ? unsentRows : itemsSearchable ? itemRows : otherItems,
    paletteRecentItems: [...paletteRecentItems, ...(!unsentMode ? unsentRows : [])],
    paletteSearchEnabled: itemSearch.searching,
    searchAllQueryIsFetching: itemSearch.pending || paletteWikiQuery.isFetching ||
      (!itemsSearchable && typed.kind !== "commands" && !unsentMode && paletteSearchText !== debouncedPaletteSearchText),
    paletteFallback,
    paletteSearchError: itemSearch.error,
    paletteSearchStatus: [
      isTauriRuntime() ? "" : "Demo data only — real Azure DevOps items are available in the desktop app.",
      ...itemSearch.warnings,
    ].filter(Boolean).join(" · "),
  };
}
