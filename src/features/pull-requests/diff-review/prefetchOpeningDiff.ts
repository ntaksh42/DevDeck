import type { QueryClient } from "@tanstack/react-query";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { fileDiffQuery } from "./fileDiffQuery";
import { isFileFilterActive } from "./fileFilter";
import { openingRange } from "./openingRange";
import { placeToReturn } from "./reviewPlace";
import { loadReviewPrefs } from "./reviewPrefs";
import { loadFileListFilter } from "./useFileSearch";
import { pullRequestChangesQuery, selectFiles } from "./usePrDiffData";
import { isViewed, loadViewedMarks } from "./viewedStore";

/** Warm only the initial single-file view. All files draws its nearby sections in scroll order. */
export async function prefetchOpeningDiff(client: QueryClient, pr: ReviewPullRequestSummary, initialPath?: string, linked = false) {
  const prefs = loadReviewPrefs();
  if (prefs.allFiles) return;
  const back = linked || initialPath ? null : placeToReturn(pr);
  if ((back?.range ?? openingRange(pr, !!initialPath)).kind !== "all") return;

  const path = initialPath ?? back?.path ?? null;
  const filter = { ...loadFileListFilter(pr), comments: prefs.comments };
  if (!path && (isFileFilterActive(filter) || filter.sort === "comments" || filter.sort === "lines")) return;

  const changes = await client.fetchQuery(pullRequestChangesQuery(pr)).catch(() => undefined);
  if (!changes) return;
  const marks = loadViewedMarks(pr);
  const file = path
    ? changes.files.find((file) => file.path === path)
    : selectFiles(changes, [], null, filter, (file) => isViewed(marks, file, changes.targetCommitId)).selected;
  if (file) await client.prefetchQuery(fileDiffQuery(pr, changes, file));
}
