/**
 * Which files of a pull request the user marked as viewed.
 *
 * Stored in localStorage for now: Azure DevOps keeps its own "Viewed" state,
 * but its REST API does not document a way to read or write it. Everything
 * else goes through this small interface so the storage can be swapped later.
 *
 * A mark remembers the content it was made on (its blob id), so a later push
 * brings back as unviewed only the files it changed (as the web UI does).
 * Marks from before that, and files without an id, go by the target commit.
 */

import { useCallback, useRef, useState } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";

const PREFIX = "prDiffViewed:";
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
  for (const old of next.slice(0, -MAX_PRS)) storage.removeItem(old);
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
  if (file.contentId && mark === file.contentId) return true;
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

/** The PR's viewed marks and the ways the review changes them. */
export function useViewedMarks(
  pr: PrViewedKey,
  allFiles: PrChangedFile[],
  targetCommitId: string | null,
) {
  const [marks, setMarks] = useState(() => loadViewedMarks(pr));
  const warnedRef = useRef(false);
  const checkViewed = useCallback((file: PrChangedFile) => isViewed(marks, file, targetCommitId), [marks, targetCommitId]);
  const viewedCount = allFiles.filter(checkViewed).length;
  function setViewed(targets: PrChangedFile[], viewed: boolean) {
    const next = targets.reduce((all, file) => withViewed(all, file, targetCommitId, viewed), marks);
    setMarks(next);
    if (!saveViewedMarks(pr, next) && !warnedRef.current) {
      warnedRef.current = true;
      pushToast(
        "Viewed marks could not be saved; they apply only to this session.",
        undefined,
        NOTICE_TOAST_MS,
      );
    }
    return next;
  }
  const toggleViewed = (file: PrChangedFile) => {
    setViewed([file], !isViewed(marks, file, targetCommitId));
  };
  return { marks, checkViewed, viewedCount, setViewed, toggleViewed };
}
