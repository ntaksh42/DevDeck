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
  projectName?: string;
  prStatuses?: ("active" | "completed" | "abandoned")[];
  wiState?: string;
  createdBy?: string;
  fromDate?: string;
  toDate?: string;
};

export async function searchAll(input: SearchAllInput): Promise<SearchAllResult> {
  const result = await invokeCommand("search_all", { input });
  return searchAllResultSchema.parse(result);
}

const codeSearchHitSchema = z.object({
  fileName: z.string(),
  path: z.string(),
  projectName: z.string(),
  repositoryName: z.string(),
  branchName: z.string().nullable().default(null),
  webUrl: z.string(),
});

const codeSearchResultsSchema = z.object({
  count: z.number(),
  results: z.array(codeSearchHitSchema),
  notice: z.string().nullable().default(null),
});

export type CodeSearchHit = z.infer<typeof codeSearchHitSchema>;
export type CodeSearchResults = z.infer<typeof codeSearchResultsSchema>;

export async function searchCode(input: {
  organizationId?: string;
  query: string;
  top?: number;
  skip?: number;
  project?: string[];
}): Promise<CodeSearchResults> {
  const result = await invokeCommand("search_code", { input });
  return codeSearchResultsSchema.parse(result);
}

const searchLocalResultSchema = z.object({
  pullRequests: pullRequestSummariesSchema,
  workItems: workItemSummariesSchema,
  elapsedMs: z.number().default(0),
});

export type SearchLocalResult = z.infer<typeof searchLocalResultSchema>;

export async function searchLocalIndex(
  input: Omit<SearchAllInput, "kind">,
): Promise<SearchLocalResult> {
  const result = await invokeCommand("search_local_index", { input });
  return searchLocalResultSchema.parse(result);
}
