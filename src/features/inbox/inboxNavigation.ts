import { navigateToPipelineRun, navigateToPullRequest, navigateToWorkItem } from "@/lib/crossLinks";
import { openExternalUrl } from "@/lib/openExternal";
import { isPipelineItem, isPullRequestItem, isThreadItem, isWorkItemItem, type InboxEntry, type InboxLink } from "./inboxPresentation";

/** Shift+Enter: the entry's pull request (at the comment) / work item / pipeline run inside DevDeck. */
export function openInboxEntryInApp(entry: InboxEntry) {
  if (isPullRequestItem(entry)) {
    navigateToPullRequest({
      organizationId: entry.organizationId,
      repositoryId: entry.repositoryId,
      pullRequestId: entry.subjectId,
      stayInView: true,
      ...(isThreadItem(entry) && entry.filePath
        ? { thread: { id: entry.threadId, filePath: entry.filePath, line: entry.line } }
        : {}),
    });
  } else if (isWorkItemItem(entry)) {
    navigateToWorkItem({ workItemId: entry.subjectId, organizationId: entry.organizationId });
  } else if (isPipelineItem(entry)) {
    navigateToPipelineRun({
      organizationId: entry.organizationId,
      projectId: entry.projectId,
      definitionId: entry.subjectId,
      buildId: entry.commentId,
    });
  }
}

export function openInboxEntryInBrowser(entry: InboxEntry) {
  if (entry.webUrl) void openExternalUrl(entry.webUrl);
}

/** 1-9 or a click on a related link, resolved in the entry's organization. */
export function openInboxLink(link: InboxLink, organizationId: string) {
  if (link.kind === "workItem") {
    navigateToWorkItem({ workItemId: link.id, organizationId });
  } else if (link.kind === "pullRequest") {
    navigateToPullRequest({ organizationId, repositoryId: link.repositoryId, pullRequestId: link.id, stayInView: true });
  } else {
    void openExternalUrl(link.url);
  }
}
