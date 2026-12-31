import { buildEmailLink } from "@/lib/emailLink";

// Builds the "Email a link" mailto: URL for a pull request, mirroring Azure
// DevOps Web's own share action (subject + body pre-filled with the title and
// URL, no recipient).
export function buildPullRequestEmailLink(pr: {
  pullRequestId: number;
  title: string;
  webUrl: string | null;
}): string {
  return buildEmailLink({ prefix: "!", id: pr.pullRequestId, title: pr.title, webUrl: pr.webUrl });
}
