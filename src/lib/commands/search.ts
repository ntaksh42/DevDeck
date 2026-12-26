import { z } from "zod";
import { invokeCommand } from "./runtime";
import { workItemSummariesSchema } from "./workItems";
import { pullRequestSummariesSchema } from "./prs";

const searchAllResultSchema = z.object({
  workItems: workItemSummariesSchema,
  pullRequests: pullRequestSummariesSchema,
  warnings: z.array(z.string()).default([]),
  totals: z.object({
    workItems: z.number(),
    pullRequests: z.number(),
  }),
});

export type SearchAllResult = z.infer<typeof searchAllResultSchema>;

export type SearchAllInput = {
  organizationId?: string;
  query: string;
  limitPerKind?: number;
  kind?: "workItems" | "pullRequests" | "linkedPullRequest";
};

export async function searchAll(input: SearchAllInput): Promise<SearchAllResult> {
  const result = await invokeCommand("search_all", { input });
  return searchAllResultSchema.parse(result);
}
