import { useQuery, useQueryClient } from "@tanstack/react-query";
import { commandErrorMessage, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { formatDate } from "@/lib/utils";
import { traceLine } from "./lineOrigin";
import { PlaceLabel, ReviewSidePanel } from "./ReviewSidePanel";

export type HistoryLine = { path: string; commitId: string; line: number; text: string };

/** The commit and pull request a line comes from (H). */
export function LineHistoryPanel({ pr, target, onClose }: { pr: ReviewPullRequestSummary; target: HistoryLine; onClose: () => void }) {
  const client = useQueryClient();
  const { path, commitId, line } = target;
  const origin = useQuery({
    queryKey: ["lineOrigin", pr.organizationId, pr.repositoryId, path, commitId, line],
    queryFn: ({ signal }) => traceLine(client, pr, { path, commitId }, line, signal),
    staleTime: Infinity,
    retry: false,
  });
  const found = origin.data;
  const commit = found?.commit;
  const open = () => {
    if (commit) void openExternalUrl(commit.webUrl);
  };
  return (
    <ReviewSidePanel
      title="Line history"
      items={[target]}
      keyOf={() => `${path}:${line}`}
      emptyText=""
      hint={commit ? "Enter open in Azure DevOps · Esc close" : "Esc close"}
      onOpen={open}
      onClose={onClose}
      renderRow={() => (
        <>
          <PlaceLabel path={path} line={line} />
          <span className="block truncate font-mono text-muted-foreground">{target.text.trim() || "(blank line)"}</span>
        </>
      )}
      renderDetail={() => (
        <div className="space-y-2 p-2.5" role="status">
          {origin.isError ? <p className="text-destructive">{commandErrorMessage(origin.error)}</p> : null}
          {origin.isLoading ? <p className="text-muted-foreground">Comparing older versions of the file…</p> : null}
          {found && !commit ? (
            <p className="text-muted-foreground">Not changed in the last {found.searched} commits to this file.</p>
          ) : null}
          {commit ? (
            <>
              <p className="text-sm font-medium">
                {commit.pullRequestId != null ? `!${commit.pullRequestId} ${commit.pullRequestTitle ?? ""}` : commit.comment}
              </p>
              <p className="text-muted-foreground">
                {commit.authorName ?? "Unknown"}
                {commit.authorDate ? ` · ${formatDate(commit.authorDate)}` : ""} · <span className="font-mono">{commit.commitId.slice(0, 8)}</span>
              </p>
              {commit.pullRequestId != null ? <p className="text-muted-foreground">Commit: {commit.comment}</p> : null}
              {found?.previous != null ? (
                <div>
                  <p className="font-medium">It replaced</p>
                  <pre className="whitespace-pre-wrap rounded bg-destructive/10 px-2 py-1 font-mono [overflow-wrap:anywhere]">{found.previous || " "}</pre>
                </div>
              ) : found?.fileStart ? (
                <p className="text-muted-foreground">The file was added or renamed there.</p>
              ) : null}
              <button type="button" onClick={open} className="h-7 rounded-md border border-input bg-field px-2 hover:bg-accent">
                Open {commit.pullRequestId != null ? "pull request" : "commit"} in Azure DevOps
              </button>
            </>
          ) : null}
          <p className="text-2xs text-muted-foreground">Found by comparing the file's versions, so a line moved inside the file counts as new.</p>
        </div>
      )}
    />
  );
}
