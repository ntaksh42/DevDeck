import { useEffect, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { getLinkedPullRequestStatus, type LinkedPullRequestStatus } from "@/lib/azdoCommands";
import { workItemQueryKeys } from "./queryKeys";

const PREVIEW_REFRESH_MS = 60_000;
const ROW_REFRESH_MS = 5 * 60_000;
/** Rows scrolled past faster than this are never looked up. */
const ROW_SETTLE_MS = 250;

/**
 * Live status of the linked pull requests, in the order of `pullRequestIds`.
 * Grid rows mount only while on screen, so a long view looks up just the rows
 * being read; closed pull requests are not polled.
 */
export function useLinkedPullRequestStatuses(
  organizationId: string,
  pullRequestIds: number[],
  scope: "row" | "preview",
  includeComments = true,
) {
  const preview = scope === "preview";
  const [settled, setSettled] = useState(preview);
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setSettled(true), ROW_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [settled]);

  const refresh = (data: LinkedPullRequestStatus | null | undefined) =>
    data && data.status !== "active" ? false : preview ? PREVIEW_REFRESH_MS : ROW_REFRESH_MS;
  return useQueries({
    queries: pullRequestIds.map((pullRequestId) => ({
      // Rows skip the comment threads, so they do not share an entry with the preview.
      queryKey: workItemQueryKeys.linkedPullRequest(organizationId, pullRequestId, includeComments),
      queryFn: () =>
        getLinkedPullRequestStatus({ organizationId, pullRequestId, includeComments }),
      enabled: settled,
      staleTime: preview ? PREVIEW_REFRESH_MS / 2 : ROW_REFRESH_MS,
      refetchInterval: (query: { state: { data?: LinkedPullRequestStatus | null } }) =>
        refresh(query.state.data),
    })),
  });
}
