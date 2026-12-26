import { useContext, useEffect } from "react";
import { QueryClientContext, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkle } from "lucide-react";
import { listResultItemIds, type ResultTarget } from "@/lib/azdoCommands";

// The result files are written outside DevDeck (by the agent), so the id list
// is polled; it is one local directory listing per target, shared by all rows.
const POLL_MS = 15_000;

// Under the preview's query key, so saving the result folder in Settings
// (which invalidates that key) also refreshes the marks.
const resultIdsKey = (target: ResultTarget) => [
  target === "pull-request" ? "reviewResultPreview" : "workItemResultPreview",
  "ids",
];

// Module-level so the query memoizes the set across the rows' renders.
const toSet = (ids: number[]): ReadonlySet<number> => new Set(ids);

// Track seen result IDs once per target across all mounted grid rows so a new
// result file invalidates matching previews once rather than once per row.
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

/** Grid-row mark: the item has an AI review / investigation result file. */
export function AgentResultMark(props: { target: ResultTarget; itemId: number }) {
  const client = useContext(QueryClientContext);
  if (!client) return null;
  return <AgentResultMarkInner {...props} />;
}

function AgentResultMarkInner({ target, itemId }: { target: ResultTarget; itemId: number }) {
  const ids = useResultIds(target);
  if (!ids?.has(itemId)) return null;
  const label = target === "pull-request" ? "AI review result available" : "AI investigation result available";
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex shrink-0 text-info">
      <Sparkle className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );
}
