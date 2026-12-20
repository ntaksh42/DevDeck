// "Changed since you last viewed" tracking. Azure DevOps has no read/unread
// API, so we remember a fingerprint of each item's observable state the last
// time the user opened it and compare against the freshly synced state. Items
// never opened before are not flagged (there is nothing to compare against).

import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";

export const LAST_SEEN_STORAGE_KEY = storageKey("azdodeck:lastSeen", 1);
export const LAST_SEEN_LIMIT = 2000;

// `commit` is kept apart from the fingerprint because it can be unknown (older
// entries, or a sync that did not report it), which must not count as a change.
type LastSeenEntry = { fingerprint: string; seenAt: string; commit?: string };
type SeenState = { key: string; fingerprint: string; commit?: string | null };
type LastSeenStore = Record<string, LastSeenEntry>;

function load(): LastSeenStore {
  return readStoredJson<LastSeenStore>(
    LAST_SEEN_STORAGE_KEY,
    (raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
      const result: LastSeenStore = {};
      for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!value || typeof value !== "object") continue;
        const entry = value as Record<string, unknown>;
        if (typeof entry.fingerprint !== "string" || typeof entry.seenAt !== "string") continue;
        result[key] = { fingerprint: entry.fingerprint, seenAt: entry.seenAt };
        if (typeof entry.commit === "string") result[key].commit = entry.commit;
      }
      return result;
    },
    {},
  );
}

/** Fingerprint of the fields whose change should count as an update. */
export function fingerprintOf(...parts: Array<string | number | boolean | null | undefined>): string {
  return parts.map((part) => String(part ?? "")).join("\u001f");
}

// What the last push in this session replaced. Viewing a PR overwrites the
// stored commit, while the files pushed since should stay listed.
const replacedCommits = new Map<string, { from: string; to: string }>();

/**
 * The commit the user last saw when `commit` is a later push, else null. Keeps
 * answering for the rest of the session after the new commit is marked as seen.
 */
export function commitSeenBefore(key: string, commit: string | null | undefined): string | null {
  if (!commit) return null;
  const seen = load()[key]?.commit;
  if (seen && seen !== commit) return seen;
  const replaced = replacedCommits.get(key);
  return replaced?.to === commit ? replaced.from : null;
}

/** Records the current state of `key` as seen. Keeps only the newest entries. */
export function markSeen({ key, fingerprint, commit }: SeenState, now: Date = new Date()): void {
  const store = load();
  const previous = store[key];
  const seenCommit = commit ?? previous?.commit;
  if (previous?.fingerprint === fingerprint && previous.commit === seenCommit) return;
  if (commit && previous?.commit && previous.commit !== commit) {
    replacedCommits.set(key, { from: previous.commit, to: commit });
  }
  store[key] = { fingerprint, seenAt: now.toISOString(), ...(seenCommit ? { commit: seenCommit } : {}) };
  const keys = Object.keys(store);
  if (keys.length > LAST_SEEN_LIMIT) {
    keys
      .sort((a, b) => store[a].seenAt.localeCompare(store[b].seenAt))
      .slice(0, keys.length - LAST_SEEN_LIMIT)
      .forEach((stale) => delete store[stale]);
  }
  writeStoredJson(LAST_SEEN_STORAGE_KEY, store);
}

/**
 * Gives entries recorded without a commit the current one, so the next push is
 * noticed without flagging every item viewed before commits were tracked.
 */
export function adoptCommits(items: ReadonlyArray<SeenState>): void {
  const store = load();
  let adopted = false;
  for (const { key, commit } of items) {
    const entry = store[key];
    if (!entry || entry.commit || !commit) continue;
    entry.commit = commit;
    adopted = true;
  }
  if (adopted) writeStoredJson(LAST_SEEN_STORAGE_KEY, store);
}

/** Keys whose current fingerprint or commit differs from the one recorded when last viewed. */
export function changedSince(items: ReadonlyArray<SeenState>): Set<string> {
  const store = load();
  const changed = new Set<string>();
  for (const { key, fingerprint, commit } of items) {
    const entry = store[key];
    if (!entry) continue;
    const pushed = !!commit && !!entry.commit && entry.commit !== commit;
    if (pushed || entry.fingerprint !== fingerprint) changed.add(key);
  }
  return changed;
}
