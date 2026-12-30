// The source commit of each pull request up to which the user has read the
// changes: moved by opening its files or voting, not by selecting its row.
// "Updated" in the lists is a separate question, kept in lastSeen.ts.

import { seenCommits } from "@/lib/lastSeen";
import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";

export const READ_COMMITS_STORAGE_KEY = storageKey("azdodeck:readCommits", 1);
export const READ_COMMITS_LIMIT = 2000;

/** `behind`: the older commit the list still showed when the files were read at `commit`. */
type ReadCommit = { commit: string; readAt: string; behind?: string };
type ReadCommitStore = Record<string, ReadCommit>;

function load(): ReadCommitStore {
  const stored = readStoredJson<ReadCommitStore | null>(
    READ_COMMITS_STORAGE_KEY,
    (raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
      const result: ReadCommitStore = {};
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        const entry = value as Partial<ReadCommit> | null;
        if (typeof entry?.commit !== "string" || typeof entry.readAt !== "string") continue;
        result[key] = { commit: entry.commit, readAt: entry.readAt };
        if (typeof entry.behind === "string") result[key].behind = entry.behind;
      }
      return result;
    },
    null,
  );
  if (stored) return stored;
  // Before this store existed, the commit last seen in the list was the one compared with.
  const seeded: ReadCommitStore = {};
  for (const { key, commit, seenAt } of seenCommits()) seeded[key] = { commit, readAt: seenAt };
  writeStoredJson(READ_COMMITS_STORAGE_KEY, seeded);
  return seeded;
}

/** Takes over the commits recorded by earlier versions, before a list marks newer ones as seen. */
export function prepareReadCommits(): void {
  load();
}

// What the last reading in this session replaced. Opening the files records
// their commit, while the files pushed since should stay listed as new.
const replacedCommits = new Map<string, { from: string; to: string }>();

/**
 * The commit read before when `commit` is a later push, else null. Keeps
 * answering for the rest of the session after the new commit was read too.
 */
export function commitReadBefore(key: string, commit: string | null | undefined): string | null {
  if (!commit) return null;
  const entry = load()[key];
  const isRead = entry && (entry.commit === commit || entry.behind === commit);
  if (entry && !isRead) return entry.commit;
  const replaced = replacedCommits.get(key);
  return replaced && replaced.to === entry?.commit ? replaced.from : null;
}

/**
 * Records that the changes up to `commit` were read. `behind` is an older commit
 * the list still shows; leave it out unless it is known to be older. Keeps only
 * the newest entries.
 */
export function markRead(
  key: string,
  commit: string | null | undefined,
  behind?: string | null,
  now: Date = new Date(),
): void {
  if (!commit) return;
  const store = load();
  const entry = store[key];
  const previous = entry?.commit;
  // A vote from a list that is behind must not take back what the files showed.
  if (entry?.behind && entry.behind === commit) return;
  const older = behind && behind !== commit ? { behind } : {};
  if (previous === commit) {
    if (older.behind && older.behind !== entry.behind) writeStoredJson(READ_COMMITS_STORAGE_KEY, { ...store, [key]: { ...entry, ...older } });
    return;
  }
  if (previous) replacedCommits.set(key, { from: previous, to: commit });
  store[key] = { commit, readAt: now.toISOString(), ...older };
  const keys = Object.keys(store);
  if (keys.length > READ_COMMITS_LIMIT) {
    keys
      .sort((a, b) => store[a].readAt.localeCompare(store[b].readAt))
      .slice(0, keys.length - READ_COMMITS_LIMIT)
      .forEach((stale) => delete store[stale]);
  }
  writeStoredJson(READ_COMMITS_STORAGE_KEY, store);
}
