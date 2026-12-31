import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { demoPullRequests } from "@/lib/demo/prData";
import { resolveLinkedPr } from "./resolveLinkedPr";

const { search, getReview } = vi.hoisted(() => ({ search: vi.fn(), getReview: vi.fn() }));
vi.mock("@/lib/azdoCommands", () => ({ searchAll: search, getPullRequestReview: getReview }));

const target = { organizationId: "org", repositoryId: "ABC", pullRequestId: 42 };
const pr = { ...demoPullRequests()[0], ...target, repositoryId: "abc" };
const unrelated = [
  { ...pr, organizationId: "other" },
  { ...pr, pullRequestId: 420 },
  { ...pr, repositoryId: "other" },
];

it("resolves only the linked PR even with similar results", async () => {
  search.mockResolvedValueOnce({ pullRequests: [...unrelated, pr] });
  await expect(resolveLinkedPr(target, new QueryClient())).resolves.toMatchObject(pr);
  expect(search).toHaveBeenCalledWith({ organizationId: "org", query: "42", kind: "linkedPullRequest" });
});

it("does not substitute a different PR when the link cannot be resolved", async () => {
  search.mockResolvedValueOnce({ pullRequests: unrelated });
  await expect(resolveLinkedPr(target, new QueryClient())).rejects.toThrow("!42");
});

it("resumes a GitHub review by repository and keeps its details in the review cache", async () => {
  const client = new QueryClient();
  const review = { title: "GitHub PR", targetRefName: "main", createdBy: "author", creationDate: null, isDraft: false };
  getReview.mockResolvedValueOnce(review);
  const searchCalls = search.mock.calls.length;
  const github = { organizationId: "github:reviewer", repositoryId: "owner/repo", pullRequestId: 42, github: true };
  await expect(resolveLinkedPr(github, client)).resolves.toMatchObject({
    repositoryName: "repo", title: review.title, webUrl: "https://github.com/owner/repo/pull/42",
  });
  expect(getReview).toHaveBeenCalledWith({
    organizationId: "github:reviewer", projectId: "owner", repositoryId: "owner/repo", pullRequestId: 42,
  });
  expect(client.getQueryData(["prReview", "github:reviewer", "owner/repo", 42])).toBe(review);
  expect(search).toHaveBeenCalledTimes(searchCalls);
});
