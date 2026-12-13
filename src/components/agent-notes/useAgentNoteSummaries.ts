import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  summarizeAgentNotes,
  type AgentNoteSummary,
  type AgentNoteTarget,
  type AppSettings,
} from "@/lib/azdoCommands";
import { navigateToPullRequest, navigateToWorkItem } from "@/lib/crossLinks";
import { showAgentNoteNotification } from "@/lib/desktopNotifications";
import { SEEN_CHANGED_EVENT } from "./noteSeen";
import { openAgentPanel } from "@/components/agent/agentSubject";

// Per-item note counts for one result folder. The files change outside
// DevDeck (the agent edits them), so the summary is polled; it is a cheap
// local directory scan. One shared query per target backs the grid badges,
// the open panel's refresh, and desktop notifications.

const POLL_MS = 5_000;

export const agentNoteSummariesKey = (target: AgentNoteTarget) => ["agentNoteSummaries", target];

export function useSummaries(target: AgentNoteTarget) {
  return useQuery({
    queryKey: agentNoteSummariesKey(target),
    queryFn: () => summarizeAgentNotes({ target }),
    refetchInterval: POLL_MS,
    // Folder not set or missing: no badges, no noise.
    retry: false,
  });
}

export function useAgentNoteSummary(
  target: AgentNoteTarget,
  itemId: number,
): AgentNoteSummary | null {
  const { data } = useSummaries(target);
  return data?.find((summary) => summary.itemId === itemId) ?? null;
}

/** Re-renders when the user marks agent replies as seen. */
export function useSeenVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(SEEN_CHANGED_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(SEEN_CHANGED_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  return version;
}

/**
 * App-wide: refreshes an item's note list as soon as its files change, and
 * raises a desktop notification when an agent replies or finishes a note.
 * The first poll only sets the baseline.
 */
export function useAgentNoteWatcher(settings: AppSettings | null) {
  const queryClient = useQueryClient();
  const workItems = useSummaries("work-item");
  const pullRequests = useSummaries("pull-request");
  const asks = useSummaries("ask");
  const previous = useRef(new Map<string, AgentNoteSummary>());
  const baselined = useRef(new Set<AgentNoteTarget>());
  const notify = !!settings?.desktopNotificationsEnabled;

  useEffect(() => {
    for (const [target, data] of [
      ["work-item", workItems.data],
      ["pull-request", pullRequests.data],
      ["ask", asks.data],
    ] as const) {
      if (!data) continue;
      const first = !baselined.current.has(target);
      baselined.current.add(target);
      for (const summary of data) {
        const key = `${target}:${summary.itemId}`;
        const before = previous.current.get(key);
        previous.current.set(key, summary);
        const changed =
          !first && (!before ||
            before.lastModifiedAt !== summary.lastModifiedAt ||
            before.lastAgentReplyAt !== summary.lastAgentReplyAt ||
            before.open !== summary.open || before.done !== summary.done ||
            before.needsYou !== summary.needsYou || before.drafts !== summary.drafts);
        if (changed) {
          void queryClient.invalidateQueries({ queryKey: ["agentNotes", target, summary.itemId] });
          if (target === "ask") {
            void queryClient.invalidateQueries({ queryKey: ["agentAsks"] });
          } else if (target === "pull-request") {
            // PrSecondaryTabs keys PR results as ["reviewResultPreview", orgId, repoId, prId],
            // so match the trailing itemId rather than element [1].
            void queryClient.invalidateQueries({
              predicate: (query) =>
                query.queryKey[0] === "reviewResultPreview" &&
                query.queryKey[query.queryKey.length - 1] === summary.itemId,
            });
          } else {
            void queryClient.invalidateQueries({
              queryKey: ["workItemResultPreview", summary.itemId],
            });
          }
        }
        if (first || !notify || !settings) continue;
        const replied =
          !!summary.lastAgentReplyAt && summary.lastAgentReplyAt !== (before?.lastAgentReplyAt ?? null);
        // Only notes the agent finished; resolving one yourself is not news.
        const finished = summary.doneByAgent > (before?.doneByAgent ?? 0);
        if (!replied && !finished) continue;
        const label =
          target === "pull-request" ? `PR !${summary.itemId}` : target === "ask" ? "your request" : `#${summary.itemId}`;
        void showAgentNoteNotification({
          title: replied ? `Agent replied on ${label}` : `Agent finished a note on ${label}`,
          body: summary.needsYou
            ? `${summary.needsYou} note${summary.needsYou === 1 ? "" : "s"} waiting for you`
            : `${summary.open} open, ${summary.done} done`,
          onClick: () =>
            target === "pull-request"
              ? navigateToPullRequest({ pullRequestId: summary.itemId })
              : target === "ask"
                ? openAgentPanel({ subject: null, askId: summary.itemId })
                : navigateToWorkItem({ workItemId: summary.itemId }),
        }, settings);
      }
    }
  }, [workItems.data, pullRequests.data, asks.data, notify, queryClient]); // eslint-disable-line react-hooks/exhaustive-deps
}
