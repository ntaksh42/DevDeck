import { z } from "zod";
import type { PrLocatorInput } from "./prReview";
import { invokeCommand } from "./runtime";

const viewedFileSchema = z.object({
  path: z.string(),
  /** A blob id or its first 8 characters; null for a deleted file. */
  contentId: z.string().nullable(),
});
export type PrViewedFile = z.infer<typeof viewedFileSchema>;

/** The files the user marked as viewed in Azure DevOps. Reading counts as a visit to the pull request. */
export async function listPullRequestViewedFiles(input: PrLocatorInput): Promise<PrViewedFile[]> {
  return z.array(viewedFileSchema).parse(await invokeCommand("list_pull_request_viewed_files", { input }));
}

export async function setPullRequestFilesViewed(
  input: PrLocatorInput & { files: PrViewedFile[]; viewed: boolean },
): Promise<void> {
  await invokeCommand("set_pull_request_files_viewed", { input });
}
