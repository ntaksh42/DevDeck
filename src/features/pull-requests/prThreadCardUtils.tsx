export { UserAvatar as CommentAvatar } from "@/components/UserAvatar";

/** Azure DevOps opens the PR with this thread scrolled into view and highlighted. */
export function threadWebUrl(baseUrl: string | null | undefined, threadId: number): string | null {
  if (!baseUrl || !/\/pullrequest\/\d+/.test(baseUrl)) return null;
  try {
    const url = new URL(baseUrl);
    url.searchParams.set("_a", "overview");
    url.searchParams.set("discussionId", String(threadId));
    return url.toString();
  } catch {
    return null;
  }
}
