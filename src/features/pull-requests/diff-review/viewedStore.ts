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

import { useState } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { nextUnviewedFile } from "./usePrDiffKeyboard";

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

function pruneOldest(): void {
  const keys: string[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  if (keys.length <= MAX_PRS) return;
  // Insertion order is not kept by localStorage; PR ids grow over time, so the
  // lowest ids are the oldest PRs.
  const id = (key: string) => Number(key.slice(key.lastIndexOf(":") + 1)) || 0;
  keys.sort((a, b) => id(a) - id(b));
  for (const key of keys.slice(0, keys.length - MAX_PRS)) window.localStorage.removeItem(key);
}

export function saveViewedMarks(pr: PrViewedKey, marks: ViewedMarks): void {
  try {
    if (Object.keys(marks).length === 0) {
      window.localStorage.removeItem(storageKey(pr));
      return;
    }
    window.localStorage.setItem(storageKey(pr), JSON.stringify(marks));
    pruneOldest();
  } catch {
    // Storage full or unavailable: viewed marks are a convenience only.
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
  if (viewed) next[file.path] = file.contentId ?? targetCommitId ?? "";
  else delete next[file.path];
  return next;
}

/** The PR's viewed marks and the ways the review changes them. */
export function useViewedMarks(
  pr: PrViewedKey,
  allFiles: PrChangedFile[],
  files: PrChangedFile[],
  targetCommitId: string | null,
  onSelect: (file: PrChangedFile | undefined) => void,
) {
  const [marks, setMarks] = useState(() => loadViewedMarks(pr));
  const checkViewed = (file: PrChangedFile) => isViewed(marks, file, targetCommitId);
  const viewedCount = allFiles.filter(checkViewed).length;
  function setViewed(targets: PrChangedFile[], viewed: boolean) {
    const next = targets.reduce((all, file) => withViewed(all, file, targetCommitId, viewed), marks);
    setMarks(next);
    saveViewedMarks(pr, next);
    return next;
  }
  const toggleViewed = (file: PrChangedFile) => {
    setViewed([file], !isViewed(marks, file, targetCommitId));
  };
  const markViewedAndNext = (file: PrChangedFile) => {
    const next = setViewed([file], true);
    onSelect(nextUnviewedFile(files, file, (f) => isViewed(next, f, targetCommitId)));
  };
  return { marks, checkViewed, viewedCount, setViewed, toggleViewed, markViewedAndNext };
}
