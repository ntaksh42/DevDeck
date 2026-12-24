import type { NotificationRecord } from "@/lib/azdoCommands";

type ListEntry =
  | { type: "header"; label: string; count: number }
  | { type: "row"; record: NotificationRecord; index: number };

// Splits the (newest-first) records into TODAY / EARLIER sections. Headers are
// flat entries so the grid's fixed-height windowing still applies; selection
// and keyboard navigation work on record indices, which skips the headers.
// `startOfToday` is the local midnight that separates the two.
export function buildEntries(
  records: NotificationRecord[],
  startOfToday: number,
): { entries: ListEntry[]; entryIndexOf: number[] } {
  const todayCount = records.filter(
    (record) => new Date(record.createdAt).getTime() >= startOfToday,
  ).length;
  const entries: ListEntry[] = [];
  const entryIndexOf: number[] = [];
  records.forEach((record, index) => {
    if (index === 0 && todayCount > 0) entries.push({ type: "header", label: "Today", count: todayCount });
    if (index === todayCount) {
      entries.push({ type: "header", label: "Earlier", count: records.length - todayCount });
    }
    entryIndexOf[index] = entries.length;
    entries.push({ type: "row", record, index });
  });
  return { entries, entryIndexOf };
}
