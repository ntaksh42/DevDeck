import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  summarizeAgentNotes,
  type AgentNoteSummary,
  type AgentNoteTarget,
} from "@/lib/azdoCommands";
import { SEEN_CHANGED_EVENT } from "./noteSeen";

// Per-item note counts for one result folder. The files change outside
// DevDeck (the agent edits them), so the summary is polled; it is a cheap
// local directory scan. One shared query per target backs the grid badges and
// the open panel's refresh.

const POLL_MS = 5_000;

export const agentNoteSummariesKey = (target: AgentNoteTarget) => ["agentNoteSummaries", target];

export function useSummaries(target: AgentNoteTarget) {
  return useQuery({
    queryKey: agentNoteSummariesKey(target),
    queryFn: () => summarizeAgentNotes({ target }),
    refetchInterval: POLL_MS,
    // Folder not set or missing: no badges and no noise.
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
 * App-wide: refreshes an item's note list as soon as its files change.
 * The first poll only sets the baseline.
 */
export function useAgentNoteWatcher() {
  const queryClient = useQueryClient();
  const workItems = useSummaries("work-item");
  const pullRequests = useSummaries("pull-request");
  const asks = useSummaries("ask");
  const previous = useRef(new Map<string, AgentNoteSummary>());
  const baselined = useRef(new Set<AgentNoteTarget>());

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
      }
    }
  }, [workItems.data, pullRequests.data, asks.data, queryClient]); // eslint-disable-line react-hooks/exhaustive-deps
}
