import { useMemo } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import type {
  PostPullRequestCommentInput,
  PrChangedFile,
  PrFileDiff,
  PrThread,
  PullRequestChanges,
  ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { buildDiffLines } from "./diffModel";
import { fileDiffQuery } from "./fileDiffQuery";
import type { DiffRange } from "./PrDiffRangeSelect";

// Azure DevOps keeps a comment's lines relative to one version of the pull
// request. The review can show another version (an older update, one commit,
// the changes since the last review, or the state before a push that arrived
// while reading), so lines are translated between the two here.

/** Where a line of `from` is in `to`; null when that line was changed or removed. */
export function lineMapper(from: string | null, to: string | null): (line: number | null) => number | null {
  if (from == null || to == null) return () => null;
  if (from === to) return (line) => line;
  const moved = new Map<number, number>();
  for (const line of buildDiffLines(from, to)) {
    if (line.kind === "context") moved.set(line.baseLine!, line.targetLine!);
  }
  return (line) => (line == null ? null : (moved.get(line) ?? null));
}

type Side = Pick<PrFileDiff, "baseContent" | "targetContent">;

/** Moves threads placed on the latest version to the version on screen. */
export function threadsOnVersion(threads: PrThread[], latest: Side, shown: Side): PrThread[] {
  const right = lineMapper(latest.targetContent, shown.targetContent);
  const left = lineMapper(latest.baseContent, shown.baseContent);
  return threads.map((thread) => {
    const onRight = thread.rightLine != null;
    const move = onRight ? right : left;
    const start = move(onRight ? thread.rightLine : thread.leftLine);
    const lastLine = onRight ? thread.rightLineEnd : thread.leftLineEnd;
    const movedEnd = move(lastLine ?? null);
    const end = lastLine == null ? null : (movedEnd ?? start);
    // The end column belongs to the last line; without that line the whole first line is meant.
    const lostEnd = lastLine != null && movedEnd == null;
    return {
      ...thread,
      rightLine: onRight ? start : null,
      rightLineEnd: onRight ? end : null,
      leftLine: onRight ? null : start,
      leftLineEnd: onRight ? null : end,
      ...(lostEnd ? { rightOffsetEnd: null, leftOffsetEnd: null } : {}),
    };
  });
}

/** Whether both sides of two versions are the same commits. */
export const sameVersion = (a: PullRequestChanges, b: PullRequestChanges) =>
  a.baseCommitId === b.baseCommitId && a.targetCommitId === b.targetCommitId;

/** A file's threads at their lines in the version on screen; `settled` once those lines are known. */
export function useThreadsOnScreen(
  pr: ReviewPullRequestSummary,
  threads: PrThread[],
  file: PrChangedFile | null,
  shown: PullRequestChanges | undefined,
  latest: PullRequestChanges | undefined,
  diff: PrFileDiff | undefined,
): { threads: PrThread[]; settled: boolean } {
  const same = !shown || !latest || sameVersion(shown, latest);
  const latestFile = latest?.files.find((candidate) => candidate.path === file?.path)
    ?? (file ? { ...file, changeType: "edit", originalPath: null, changeTrackingId: null } : null);
  const anchored = threads.some((thread) => thread.rightLine != null || thread.leftLine != null);
  const translate = !same && anchored;
  const needed = translate && !!latestFile;
  const { data, isError } = useQuery({ ...fileDiffQuery(pr, latest, latestFile), enabled: needed });
  const placed = useMemo(() => {
    if (!translate) return threads;
    // Until the other version is known, no line is better than a wrong one.
    if (!needed || !data || !diff) return threads.map((thread) => ({ ...thread, rightLine: null, leftLine: null, rightLineEnd: null, leftLineEnd: null }));
    return threadsOnVersion(threads, data, diff);
  }, [translate, needed, threads, data, diff]);
  return { threads: placed, settled: !needed || !!data || isError };
}

export type CommentAnchor = Pick<
  PostPullRequestCommentInput,
  | "rightLine" | "rightLineEnd" | "rightOffset" | "rightOffsetEnd"
  | "leftLine" | "leftLineEnd" | "leftOffset" | "leftOffsetEnd"
>;
export type AnchoredComment = Omit<PostPullRequestCommentInput, "organizationId" | "projectId" | "repositoryId" | "pullRequestId">;

/** The comment as a note on the whole file, quoting the code it is about. */
function quoted(content: string, code: string, label: string, versionName: string): string {
  return `${label} (${versionName}):\n\n\`\`\`\n${code}\n\`\`\`\n\n${content}`;
}

/**
 * What to send for a comment written on the version on screen. An update names
 * its iterations and Azure DevOps follows the line from there. A single commit
 * or a since-last-review diff is no iteration (and GitHub has none), so the line is looked up in the
 * latest version; when it is gone, the comment goes on the file with the code quoted.
 */
export async function anchorComment(input: {
  client: QueryClient;
  pr: ReviewPullRequestSummary;
  range: DiffRange;
  file: PrChangedFile;
  shown: PullRequestChanges;
  latest: PullRequestChanges | undefined;
  diff: PrFileDiff;
  anchor: CommentAnchor | null;
  content: string;
  code: string;
  label: string;
}): Promise<AnchoredComment> {
  const { client, pr, range, file, shown, latest, diff, anchor, content } = input;
  const plain: AnchoredComment = { content, filePath: file.path, ...(anchor ?? {}) };
  if (!anchor) return plain;
  if (shown.iterationId != null && file.changeTrackingId != null) {
    return { ...plain, iterationId: shown.iterationId, compareTo: shown.compareTo ?? 0, changeTrackingId: file.changeTrackingId };
  }
  if (!latest || sameVersion(shown, latest)) return plain;
  const onRight = anchor.rightLine != null;
  const latestFile = latest.files.find((candidate) => candidate.path === file.path);
  const current = latestFile ? await client.fetchQuery(fileDiffQuery(pr, latest, latestFile)) : null;
  const move = current
    ? lineMapper(onRight ? diff.targetContent : diff.baseContent, onRight ? current.targetContent : current.baseContent)
    : () => null;
  const start = move((onRight ? anchor.rightLine : anchor.leftLine) ?? null);
  const lastLine = onRight ? anchor.rightLineEnd : anchor.leftLineEnd;
  const end = lastLine == null ? undefined : move(lastLine);
  if (start == null || end === null) {
    const version = range.kind === "commit" ? `commit ${range.commitId.slice(0, 8)}` : "before the latest push";
    return { filePath: file.path, content: quoted(content, input.code, input.label, version) };
  }
  return {
    filePath: file.path,
    content,
    ...(onRight
      ? { rightLine: start, rightLineEnd: end, rightOffset: anchor.rightOffset, rightOffsetEnd: anchor.rightOffsetEnd }
      : { leftLine: start, leftLineEnd: end, leftOffset: anchor.leftOffset, leftOffsetEnd: anchor.leftOffsetEnd }),
    ...(latest.iterationId != null && latestFile?.changeTrackingId != null
      ? { iterationId: latest.iterationId, compareTo: 0, changeTrackingId: latestFile.changeTrackingId }
      : {}),
  };
}
