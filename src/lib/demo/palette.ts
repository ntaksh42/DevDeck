import type { SearchAllInput, SearchAllResult } from "@/lib/azdoCommands";
import { demoPullRequests, demoReviewPullRequests, demoPrReviewDetail } from "./prData";
import { demoLinkedPullRequestStatus } from "./linkedPullRequests";
import { demoWorkItems } from "./workItems";

/** `everyField`: as the desktop's local index does, find each word in any field instead of the title. */
export function demoPaletteSearch(input?: SearchAllInput, everyField = false): SearchAllResult {
  const query = input?.query.trim().toLowerCase() ?? "";
  const limit = Math.max(1, Math.min(input?.limitPerKind ?? 5, 50));
  const projectFilter = input?.projectName?.trim().toLowerCase() || "";
  const wiStateFilter = input?.wiState?.trim().toLowerCase() || "";
  const authorFilter = input?.createdBy?.trim().toLowerCase() || "";
  const fromDate = input?.fromDate?.trim() || "";
  const toDate = input?.toDate?.trim() || "";
  const hasFilters = Boolean(projectFilter || wiStateFilter || authorFilter || fromDate || toDate);
  const statuses = (input?.prStatuses ?? []).map((s) => s.toLowerCase()).filter(Boolean);
  const allowedPrStatuses = statuses.length > 0 ? statuses : ["active"];
  if (!query && !hasFilters && allowedPrStatuses.length === 1 && allowedPrStatuses[0] === "active") {
    return { workItems: [], pullRequests: [], totals: { workItems: 0, pullRequests: 0 }, warnings: [] };
  }
  const matches = (org: string, id: number, title: string, projectName: string, ...fields: (string | null | undefined)[]) =>
    (!input?.organizationId || org === input.organizationId) &&
    (!projectFilter || projectName.toLowerCase() === projectFilter) &&
    (!query || (/^\d+$/.test(query) ? Number(query) === id : everyField
      ? query.split(/\s+/).every((term) => [title, projectName, ...fields].join("\n").toLowerCase().includes(term))
      : title.toLowerCase().includes(query)));
  const matchesDay = (iso: string | null | undefined) => {
    const day = iso?.slice(0, 10) ?? "";
    if (fromDate && (!day || day < fromDate)) return false;
    if (toDate && (!day || day > toDate)) return false;
    return true;
  };
  const linked = input?.kind === "linkedPullRequest";
  const workItems = (linked || input?.kind === "pullRequests" ? [] : demoWorkItems()).filter(
    (wi) =>
      matches(wi.organizationId, wi.id, wi.title, wi.projectName, wi.workItemType, wi.state, wi.assignedTo, wi.tags) &&
      (!wiStateFilter || (wi.state ?? "").toLowerCase() === wiStateFilter) &&
      matchesDay(wi.changedDate),
  );
  const allPrs = demoPullRequests();
  const pullRequests = allPrs.filter(
    (pr) => linked || allowedPrStatuses.includes(pr.status.toLowerCase()),
  );
  // Include active review-cache PRs, as the desktop's shared PR cache does.
  if (linked || allowedPrStatuses.includes("active")) {
    for (const pr of demoReviewPullRequests()) {
      if (!allPrs.some((row) => row.repositoryId === pr.repositoryId && row.pullRequestId === pr.pullRequestId)) {
        pullRequests.push({ ...pr, status: "active", closedDate: null,
          sourceRefName: demoPrReviewDetail(pr.pullRequestId).sourceRefName });
      }
    }
  }
  if (linked && query === "9001") {
    const status = demoLinkedPullRequestStatus({ pullRequestId: 9001 })!;
    pullRequests.push({
      organizationId: "contoso", projectId: "demo-project-guid", projectName: "demo-project",
      repositoryId: "demo-repo-guid", repositoryName: "demo-repo", pullRequestId: 9001,
      title: status.title, status: status.status, createdBy: null, creationDate: "2026-05-01T00:00:00Z",
      closedDate: status.closedDate, sourceRefName: "refs/heads/retry", targetRefName: "refs/heads/release/2.4",
      webUrl: "https://dev.azure.com/contoso/demo-project-guid/_git/demo-repo-guid/pullrequest/9001", isDraft: false,
    });
  }
  const matchedPrs = (input?.kind === "workItems" ? [] : pullRequests).filter(
    (pr) =>
      matches(pr.organizationId, pr.pullRequestId, pr.title, pr.projectName, pr.repositoryName, pr.createdBy, pr.sourceRefName) &&
      (!authorFilter || (pr.createdBy ?? "").toLowerCase().includes(authorFilter)) &&
      matchesDay(pr.creationDate),
  );
  workItems.sort((a, b) => Number(String(b.id) === query) - Number(String(a.id) === query) ||
    Date.parse(b.changedDate ?? "1970-01-01") - Date.parse(a.changedDate ?? "1970-01-01"));
  matchedPrs.sort((a, b) => Number(String(b.pullRequestId) === query) - Number(String(a.pullRequestId) === query) ||
    Date.parse(b.creationDate) - Date.parse(a.creationDate));
  return { workItems: workItems.slice(0, limit), pullRequests: matchedPrs.slice(0, limit),
    warnings: [], totals: { workItems: workItems.length, pullRequests: matchedPrs.length } };
}
