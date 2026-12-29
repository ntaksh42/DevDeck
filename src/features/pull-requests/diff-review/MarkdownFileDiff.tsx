import { useMemo, type ComponentProps } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getPullRequestFileImages, prLocator, type PrChangedFile, type PullRequestChanges, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { useAttachmentImages } from "@/lib/useAttachmentImages";
import { MarkdownDiffView, type MarkdownImages } from "./MarkdownDiffView";
import { repoImagePath } from "./repoImagePath";

/** A rendered Markdown file, each side with the images of its own version. */
export function MarkdownFileDiff({ pr, file, changes, ...view }: {
  pr: ReviewPullRequestSummary;
  file: PrChangedFile;
  changes: PullRequestChanges;
} & Omit<ComponentProps<typeof MarkdownDiffView>, "images">) {
  const client = useQueryClient();
  const attachment = useAttachmentImages(pr.organizationId);
  const { baseCommitId, targetCommitId } = changes;
  const images = useMemo<MarkdownImages>(() => {
    const from = (markdownPath: string, before: boolean) => (src: string) => {
      const filePath = repoImagePath(src, markdownPath);
      const commitId = before ? baseCommitId : targetCommitId;
      if (!filePath || !commitId) return null;
      return client.fetchQuery({
        queryKey: ["prMarkdownImage", pr.organizationId, pr.repositoryId, filePath, commitId],
        staleTime: Infinity,
        // The change type picks the one version to load.
        queryFn: async () => {
          const found = await getPullRequestFileImages({
            ...prLocator(pr), filePath, originalPath: null, changeType: before ? "delete" : "add", baseCommitId, targetCommitId,
          });
          return before ? found.baseDataUrl : found.targetDataUrl;
        },
      });
    };
    return { baseUrl: pr.webUrl, attachment, file: { left: from(file.originalPath ?? file.path, true), right: from(file.path, false) } };
  }, [client, pr, attachment, file.originalPath, file.path, baseCommitId, targetCommitId]);
  return <MarkdownDiffView {...view} images={images} />;
}
