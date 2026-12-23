import { expect, it, vi } from "vitest";
import { demoPullRequests } from "@/lib/demo/prData";
import { resolveLinkedPr } from "./resolveLinkedPr";

const search = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", () => ({ searchAll: search }));

const target = { organizationId: "org", repositoryId: "ABC", pullRequestId: 42 };
const pr = { ...demoPullRequests().pullRequests[0], ...target, repositoryId: "abc" };
const unrelated = [
  { ...pr, organizationId: "other" },
  { ...pr, pullRequestId: 420 },
  { ...pr, repositoryId: "other" },
];

it("resolves only the linked PR even with similar results", async () => {
  search.mockResolvedValueOnce({ pullRequests: [...unrelated, pr] });
  await expect(resolveLinkedPr(target)).resolves.toMatchObject(pr);
  expect(search).toHaveBeenCalledWith({ organizationId: "org", query: "42", kind: "linkedPullRequest" });
});

it("does not substitute a different PR when the link cannot be resolved", async () => {
  search.mockResolvedValueOnce({ pullRequests: unrelated });
  await expect(resolveLinkedPr(target)).rejects.toThrow("!42");
});
