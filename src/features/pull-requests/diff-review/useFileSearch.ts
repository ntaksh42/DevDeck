import { useEffect, useMemo, useState } from "react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { EMPTY_FILE_FILTER, type CommentFilter, type FileFilter } from "./fileFilter";

const keyOf = (pr: ReviewPullRequestSummary) => `prDiffFileFilter:${pr.organizationId}/${pr.repositoryId}/${pr.pullRequestId}`;

export function loadFileListFilter(pr: ReviewPullRequestSummary): FileFilter {
  try {
    const stored = JSON.parse(window.localStorage.getItem(keyOf(pr)) ?? "null") as (Omit<FileFilter, "kinds"> & { kinds: string[] }) | null;
    return stored ? { ...EMPTY_FILE_FILTER, ...stored, kinds: new Set(stored.kinds) } : EMPTY_FILE_FILTER;
  } catch {
    return EMPTY_FILE_FILTER;
  }
}

/** The file list filter of one pull request, kept for the next time it is reviewed. */
export function useFileListFilter(pr: ReviewPullRequestSummary, comments: CommentFilter, onComments: (value: CommentFilter) => void) {
  const key = keyOf(pr);
  const [stored, setStored] = useState(() => loadFileListFilter(pr));
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify({ ...stored, kinds: [...stored.kinds] }));
    } catch {
      // Storage full or disabled: the filter just does not carry over.
    }
  }, [key, stored]);
  const filter = useMemo(() => ({ ...stored, comments }), [stored, comments]);
  const setFilter = (value: FileFilter) => { setStored(value); onComments(value.comments); };
  return [filter, setFilter] as const;
}

/** The files opened in this review, the last one first. */
export function useRecentFiles(path: string | undefined) {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (path) setRecent((all) => [path, ...all.filter((other) => other !== path)]);
  }, [path]);
  return recent;
}
