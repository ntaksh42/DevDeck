import type { QueryClient } from "@tanstack/react-query";
import { listFileCommits, prLocator, type FileCommit, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { buildDiffLines, pairSplitRows } from "./diffModel";
import { fileAtCommitQuery } from "./fileDiffQuery";

export type LineOrigin = {
  /** The commit that last wrote the line; null when it is older than the commits read. */
  commit: FileCommit | null;
  /** What the line replaced, when it took another one's place. */
  previous: string | null;
  /** The file itself starts (or was renamed) at that commit. */
  fileStart: boolean;
  /** Commits read. */
  searched: number;
};

/** One server page of history; a longer one is cut here. */
const PAGE = 40;

/**
 * Finds the commit a line comes from. Azure DevOps has no public blame API, so
 * the line is followed back through the file's versions by comparing their
 * text until a version does not have it.
 */
export async function traceLine(
  client: QueryClient,
  pr: ReviewPullRequestSummary,
  file: { path: string; commitId: string },
  line: number,
  signal: AbortSignal,
): Promise<LineOrigin> {
  const commits = await client.fetchQuery({
    queryKey: ["fileCommits", pr.organizationId, pr.repositoryId, file.path, file.commitId],
    queryFn: () => listFileCommits({ ...prLocator(pr), filePath: file.path, commitId: file.commitId }),
    staleTime: Infinity,
  });
  const read = async (commitId: string) => {
    const { targetContent, targetUnavailableReason } = await client.fetchQuery(fileAtCommitQuery(pr, commitId, file.path));
    if (targetUnavailableReason && targetUnavailableReason !== "missing") throw new Error("An older version of this file cannot be shown as text.");
    return targetUnavailableReason ? null : targetContent;
  };
  let current = await read(file.commitId);
  let at = line;
  for (let i = 0; i < commits.length; i += 1) {
    signal.throwIfAborted();
    const older = commits[i + 1];
    // Reading one ahead keeps a long history from feeling like one.
    if (commits[i + 2]) void client.prefetchQuery(fileAtCommitQuery(pr, commits[i + 2].commitId, file.path));
    const content = older ? await read(older.commitId) : null;
    if (content == null) {
      const cut = !older && commits.length >= PAGE;
      return { commit: cut ? null : commits[i], previous: null, fileStart: !cut, searched: i + 1 };
    }
    const lines = buildDiffLines(content, current);
    const here = lines.find((candidate) => candidate.targetLine === at);
    if (!here) throw new Error("The line is not in this version of the file.");
    if (here.kind === "add") {
      const pair = pairSplitRows(lines).find((row) => row.right === here);
      return { commit: commits[i], previous: pair?.left?.text ?? null, fileStart: false, searched: i + 1 };
    }
    at = here.baseLine!;
    current = content;
  }
  return { commit: null, previous: null, fileStart: false, searched: commits.length };
}
