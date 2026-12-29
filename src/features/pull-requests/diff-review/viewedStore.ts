/**
 * Which files of a pull request the user marked as viewed.
 *
 * Kept in localStorage, so they show at once and without a connection, and
 * shared with the Azure DevOps web UI through `viewedSync.ts`.
 *
 * A mark remembers the content it was made on (its blob id), so a later push
 * brings back as unviewed only the files it changed (as the web UI does).
 * Marks from before that, and files without an id, go by the target commit.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PrChangedFile, PullRequestChanges } from "@/lib/azdoCommands";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";
import { isSyncable, loadSync, MARKS_PREFIX as PREFIX, markKey, readViewed, saveSync, sendPending, SYNC_PREFIX, viewedFile, type SyncedPr } from "./viewedSync";

/** Older PRs are dropped once more than this many are remembered. */
const MAX_PRS = 200;

export type PrViewedKey = { organizationId: string; repositoryId: string; pullRequestId: number };
/** path -> the content (or target commit) the file was viewed at. */
export type ViewedMarks = Record<string, string>;

function storageKey(pr: PrViewedKey): string {
  return `${PREFIX}${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`;
}

export function loadViewedMarks(pr: PrViewedKey): ViewedMarks {
  try {
    const raw = window.localStorage.getItem(storageKey(pr));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const marks: ViewedMarks = {};
    for (const [path, commit] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof commit === "string") marks[path] = commit;
    }
    return marks;
  } catch {
    return {};
  }
}

const ORDER_KEY = "prDiffViewedOrder";

function remember(key: string, present: boolean) {
  const storage = window.localStorage;
  let order: string[] = [];
  try {
    const saved: unknown = JSON.parse(storage.getItem(ORDER_KEY) ?? "[]");
    if (Array.isArray(saved)) order = saved.filter((k) => typeof k === "string" && k.startsWith(PREFIX));
  } catch { /* Rebuild a damaged index from legacy entries. */ }
  const keys = new Set<string>();
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(PREFIX) && k !== key) keys.add(k);
  }
  const known = order.filter((k) => keys.delete(k));
  // Legacy marks have no timestamp. Evict them before any known recent edits.
  const next = [...keys, ...known, ...(present ? [key] : [])];
  for (const old of next.slice(0, -MAX_PRS)) {
    storage.removeItem(old);
    storage.removeItem(old.replace(PREFIX, SYNC_PREFIX));
  }
  storage.setItem(ORDER_KEY, JSON.stringify(next.slice(-MAX_PRS)));
}

export function saveViewedMarks(pr: PrViewedKey, marks: ViewedMarks): boolean {
  try {
    if (Object.keys(marks).length === 0) {
      window.localStorage.removeItem(storageKey(pr));
      remember(storageKey(pr), false);
      return true;
    }
    window.localStorage.setItem(storageKey(pr), JSON.stringify(marks));
    remember(storageKey(pr), true);
    return true;
  } catch {
    // Storage full or unavailable: viewed marks stay in memory for this session.
    return false;
  }
}

type ViewedFile = Pick<PrChangedFile, "path" | "contentId">;

/** Viewed only when marked on the content the diff now shows. */
export function isViewed(marks: ViewedMarks, file: ViewedFile, targetCommitId: string | null): boolean {
  const mark = marks[file.path];
  if (mark == null) return false;
  // The APIs do not all write a blob id in the same case.
  if (file.contentId && mark.toLowerCase() === file.contentId.toLowerCase()) return true;
  return targetCommitId == null ? !file.contentId : mark === targetCommitId;
}

export function withViewed(
  marks: ViewedMarks,
  file: ViewedFile,
  targetCommitId: string | null,
  viewed: boolean,
): ViewedMarks {
  const next = { ...marks };
  if (viewed) next[file.path] = file.contentId || targetCommitId || "";
  else delete next[file.path];
  return next;
}

/** How long an opening review waits for the marks in Azure DevOps before it settles on a file. */
const SETTLE_MS = 500;
const NO_FILES: PrChangedFile[] = [];

/**
 * The PR's viewed marks and the ways the review changes them. `whole` is all
 * its changes, which the marks in Azure DevOps are compared with on opening.
 */
export function useViewedMarks(
  pr: SyncedPr,
  allFiles: PrChangedFile[],
  targetCommitId: string | null,
  whole?: Pick<PullRequestChanges, "files" | "targetCommitId">,
) {
  const [marks, setMarks] = useState(() => loadViewedMarks(pr));
  const marksRef = useRef(marks);
  /** The marks in Azure DevOps with the changes made here; null until they are read. */
  const [remote, setRemote] = useState<ReadonlySet<string> | null>(null);
  /** Changed since opening, which the marks read meanwhile may not know. */
  const changedRef = useRef(new Map<string, boolean>());
  const warnedRef = useRef(false);
  const syncable = isSyncable(pr);
  const read = useQuery({
    queryKey: ["prViewedFiles", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => readViewed(pr),
    enabled: syncable,
    // Read once each time the review opens: Azure DevOps counts every read as a visit.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });

  const checkViewed = useCallback((file: PrChangedFile) => {
    if (isViewed(marks, file, targetCommitId)) return true;
    const known = remote && viewedFile(file);
    return !!known && remote.has(markKey(known));
  }, [marks, remote, targetCommitId]);
  const viewedCount = allFiles.filter(checkViewed).length;

  const keep = useCallback((next: ViewedMarks) => {
    marksRef.current = next;
    setMarks(next);
    if (saveViewedMarks(pr, next) || warnedRef.current) return;
    warnedRef.current = true;
    pushToast("Viewed marks could not be saved; they apply only to this session.", undefined, NOTICE_TOAST_MS);
  }, [pr]);

  // Bring both sides together once the marks and the files are known.
  useEffect(() => {
    if (!read.data || !whole?.files.length || remote) return;
    const { joined, pending } = loadSync(pr);
    const found = new Set(read.data.map(markKey));
    const here = new Map([...Object.entries(pending).map(([key, change]) => [key, change.viewed] as const), ...changedRef.current]);
    for (const [key, viewed] of here) if (viewed) found.add(key); else found.delete(key);
    let next = marksRef.current;
    for (const file of whole.files) {
      const known = viewedFile(file);
      if (!known) continue;
      const key = markKey(known);
      const local = isViewed(next, file, whole.targetCommitId);
      if (found.has(key) === local) continue;
      if (local && !joined && !here.has(key)) {
        // Marked before the marks were shared: Azure DevOps gets it too.
        found.add(key);
        pending[key] = { ...known, viewed: true };
      } else {
        next = withViewed(next, file, whole.targetCommitId, !local);
      }
    }
    if (next !== marksRef.current) keep(next);
    setRemote(found);
    saveSync(pr, { joined: true, pending });
    void sendPending(pr);
  }, [read.data, whole, remote, pr, keep]);

  const [waited, setWaited] = useState(false);
  const loaded = !!whole;
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => setWaited(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [loaded]);

  /** The id as the pull request's own file list writes it, which the web UI compares with. */
  const listed = useMemo(() => new Map((whole?.files ?? NO_FILES).flatMap((file) => {
    const known = viewedFile(file);
    return known ? [[markKey(known), known] as const] : [];
  })), [whole]);

  function setViewed(targets: PrChangedFile[], viewed: boolean) {
    const next = targets.reduce((all, file) => withViewed(all, file, targetCommitId, viewed), marksRef.current);
    keep(next);
    if (!syncable) return next;
    const sync = loadSync(pr);
    const found = new Set(remote);
    for (const file of targets) {
      const known = viewedFile(file);
      if (!known) continue;
      const key = markKey(known);
      changedRef.current.set(key, viewed);
      sync.pending[key] = { ...(listed.get(key) ?? known), viewed };
      if (viewed) found.add(key); else found.delete(key);
    }
    if (remote) setRemote(found);
    saveSync(pr, { joined: sync.joined || !!remote, pending: sync.pending });
    void sendPending(pr);
    return next;
  }
  const toggleViewed = (file: PrChangedFile) => {
    setViewed([file], !checkViewed(file));
  };
  /** The marks may still change which file is the first to read. */
  const settling = syncable && !remote && !read.isError && !waited;
  return { marks, checkViewed, viewedCount, setViewed, toggleViewed, settling };
}
