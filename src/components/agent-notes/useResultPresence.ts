import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listResultItemIds, type ResultTarget } from "@/lib/azdoCommands";

// The result files are written outside DevDeck (by the agent), so the id list
// is polled; it is one local directory listing per target.
const POLL_MS = 15_000;

// Under the preview's query key, so saving the result folder in Settings
// (which invalidates that key) also refreshes the ids.
const resultIdsKey = (target: ResultTarget) => [
  target === "pull-request" ? "reviewResultPreview" : "workItemResultPreview",
  "ids",
];

// Module-level so the query memoizes the set across renders.
const toSet = (ids: number[]): ReadonlySet<number> => new Set(ids);

// Track seen result IDs once per target, so a new result file invalidates
// matching previews once however many panes ask.
const seenResultIds = new Map<ResultTarget, ReadonlySet<number>>();

function useResultIds(target: ResultTarget): ReadonlySet<number> | undefined {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: resultIdsKey(target),
    queryFn: () => listResultItemIds(target),
    refetchInterval: POLL_MS,
    retry: false,
    select: toSet,
  });
  useEffect(() => {
    if (!data) return;
    const previous = seenResultIds.get(target);
    if (previous === data) return;
    seenResultIds.set(target, data);
    if (!previous) return;
    const prefix = target === "pull-request" ? "reviewResultPreview" : "workItemResultPreview";
    for (const id of data) {
      if (!previous.has(id)) {
        void queryClient.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] === prefix && query.queryKey[query.queryKey.length - 1] === id,
        });
      }
    }
  }, [data, queryClient, target]);
  return data;
}

/** True when a result HTML file exists for the given PR or work item. */
export function useHasResult(target: ResultTarget, itemId: number | null | undefined): boolean {
  const ids = useResultIds(target);
  return itemId != null && !!ids?.has(itemId);
}

/** Like `useHasResult`, but undefined until it is known. */
export function useResultPresence(target: ResultTarget, itemId: number | null | undefined): boolean | undefined {
  const ids = useResultIds(target);
  return itemId == null || !ids ? undefined : ids.has(itemId);
}
