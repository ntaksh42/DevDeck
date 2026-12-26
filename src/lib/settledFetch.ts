import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** Selections closer together than this are passed through, not looked at. */
const PASSING_MS = 250;
/** How long a selection reached that way has to stay before it is fetched. */
export const SETTLE_MS = 150;

type Selection = { list: string; id: string | number | undefined };

/** Kept per list: choosing a saved view also selects a row in the list it shows. */
const lastIn = new Map<string, { id: Selection["id"]; at: number; passing: boolean }>();

/** Whether the selection got here by going quickly from one row to the next. */
export function isPassing({ list, id }: Selection): boolean {
  let last = lastIn.get(list);
  if (!last || id !== last.id) {
    const now = performance.now();
    last = { id, at: now, passing: !!last && now - last.at < PASSING_MS };
    lastIn.set(list, last);
  }
  return last.passing;
}

/**
 * Keeps a preview from sending requests for every row the reader steps past.
 * Await it first in the query function of data that follows the selected row.
 * A single step fetches at once; while rows go by quickly, only the one the
 * selection comes to rest on is fetched. All queries of one selected row share
 * the decision.
 *
 * It does not use the query's abort signal, which would also throw away the
 * answer to a request already sent when the reader moves on.
 */
export async function whenSettled(selected: Selection, { client, queryKey }: { client: QueryClient; queryKey: QueryKey }): Promise<void> {
  if (!isPassing(selected)) return;
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  const query = client.getQueryCache().find({ queryKey, exact: true });
  if (!query || query.getObserversCount() > 0) return;
  // Back to how it was before, so selecting the row again fetches it.
  await client.cancelQueries({ queryKey, exact: true });
  throw new Error("Passed by before it was fetched.");
}
