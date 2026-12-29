/**
 * Shares the Viewed marks with Azure DevOps.
 *
 * Azure DevOps names a mark by the file's path and the start of its blob id. A
 * change is written down here before it is sent and removed once it arrived, so
 * one that could not be sent goes out when the pull request is opened again.
 */

import {
  commandErrorMessage,
  listPullRequestViewedFiles,
  prLocator,
  setPullRequestFilesViewed,
  type PrChangedFile,
  type PrViewedFile,
} from "@/lib/azdoCommands";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";

/** The marks themselves (`viewedStore.ts`), and what is known of their exchange. */
export const MARKS_PREFIX = "prDiffViewed:";
export const SYNC_PREFIX = "prDiffViewedSync:";

export type SyncedPr = Parameters<typeof prLocator>[0];
type Change = PrViewedFile & { viewed: boolean };
export type ViewedSync = {
  /** The marks of this PC and Azure DevOps were brought together once. */
  joined: boolean;
  /** Changes not sent yet, by `markKey`. */
  pending: Record<string, Change>;
};

/** Marks are kept on this PC only for GitHub. */
export const isSyncable = (pr: { organizationId: string }) => !pr.organizationId.startsWith("github:");

function syncStorageKey(pr: { organizationId: string; repositoryId: string; pullRequestId: number }): string {
  return `${SYNC_PREFIX}${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`;
}

/** How Azure DevOps knows the file's content; null when it cannot be told. */
export function viewedFile(file: Pick<PrChangedFile, "path" | "contentId" | "changeType">): PrViewedFile | null {
  const types = file.changeType.toLowerCase().split(",").map((type) => type.trim());
  if (types.includes("delete") && !types.includes("rename")) return { path: file.path, contentId: null };
  return file.contentId && file.contentId.length >= 8 ? { path: file.path, contentId: file.contentId } : null;
}

/** The same for every spelling of the blob id. */
export function markKey(file: PrViewedFile): string {
  return `${file.contentId?.slice(0, 8).toLowerCase() ?? ""}@${file.path}`;
}

/** Holds what storage refused to keep, for this session. */
const unsaved = new Map<string, ViewedSync>();

export function loadSync(pr: SyncedPr): ViewedSync {
  const key = syncStorageKey(pr);
  const kept = unsaved.get(key);
  if (kept) return kept;
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as Partial<ViewedSync> | null;
    return { joined: saved?.joined === true, pending: { ...saved?.pending } };
  } catch {
    return { joined: false, pending: {} };
  }
}

export function saveSync(pr: SyncedPr, sync: ViewedSync) {
  const key = syncStorageKey(pr);
  try {
    // Without marks on this PC there is nothing to bring together either.
    const idle = !Object.keys(sync.pending).length && !window.localStorage.getItem(key.replace(SYNC_PREFIX, MARKS_PREFIX));
    if (idle) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(sync));
    unsaved.delete(key);
  } catch {
    unsaved.set(key, sync);
  }
}

/** Organizations whose failure was already reported, until a change arrives again. */
const reported = new Set<string>();
const sending = new Map<string, Promise<void>>();

async function sendAll(pr: SyncedPr) {
  for (;;) {
    const waiting = Object.entries(loadSync(pr).pending);
    if (!waiting.length) return;
    for (const viewed of [true, false]) {
      const part = waiting.filter(([, change]) => change.viewed === viewed);
      if (!part.length) continue;
      const files = part.map(([, { path, contentId }]) => ({ path, contentId }));
      await setPullRequestFilesViewed({ ...prLocator(pr), files, viewed });
      const sync = loadSync(pr);
      // One changed again meanwhile is still to be sent.
      for (const [key] of part) if (sync.pending[key]?.viewed === viewed) delete sync.pending[key];
      saveSync(pr, sync);
    }
    reported.delete(pr.organizationId);
  }
}

/** Sends the waiting changes, one request at a time; those made meanwhile go out together after it. */
export function sendPending(pr: SyncedPr): Promise<void> {
  const key = syncStorageKey(pr);
  const running = sending.get(key);
  if (running) return running;
  const run = sendAll(pr)
    .catch((error: unknown) => {
      if (reported.has(pr.organizationId)) return;
      reported.add(pr.organizationId);
      pushToast(
        `Viewed marks could not be sent to Azure DevOps (${commandErrorMessage(error)}). They stay on this PC and are sent when you open the pull request again.`,
        undefined,
        NOTICE_TOAST_MS,
      );
    })
    .finally(() => sending.delete(key));
  sending.set(key, run);
  return run;
}

/** Resolves once nothing is on its way. */
export const viewedSent = () => Promise.all(sending.values());

/** The marks in Azure DevOps, after this PC's waiting changes. */
export async function readViewed(pr: SyncedPr): Promise<PrViewedFile[]> {
  await sendPending(pr);
  return listPullRequestViewedFiles(prLocator(pr));
}
