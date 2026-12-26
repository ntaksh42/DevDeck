import { z } from "zod";
import {
  invokeCommand,
  mentionCandidateSchema,
  mentionCandidatesSchema,
  MentionCandidate,
  prFileDiffSchema,
  PrFileDiff,
} from "./runtime";

const prReviewerSchema = z.object({
  id: z.string().nullable(),
  displayName: z.string(),
  vote: z.number(),
  voteLabel: z.string(),
  isRequired: z.boolean(),
  isMe: z.boolean(),
});

export type PrReviewer = z.infer<typeof prReviewerSchema>;

const prCommentSchema = z.object({
  id: z.number(),
  parentCommentId: z.number().nullable(),
  content: z.string().nullable(),
  author: z.string().nullable(),
  publishedDate: z.string().nullable(),
  isSystem: z.boolean(),
  isMine: z.boolean(),
  likesCount: z.number().default(0),
  isLikedByMe: z.boolean().default(false),
});

export type PrComment = z.infer<typeof prCommentSchema>;

const prThreadSchema = z.object({
  id: z.number(),
  status: z.string().nullable(),
  isResolved: z.boolean(),
  filePath: z.string().nullable(),
  rightLine: z.number().nullable(),
  rightLineEnd: z.number().nullable().default(null),
  rightOffset: z.number().nullable().optional(),
  rightOffsetEnd: z.number().nullable().optional(),
  leftLine: z.number().nullable().default(null),
  leftLineEnd: z.number().nullable().default(null),
  leftOffset: z.number().nullable().optional(),
  leftOffsetEnd: z.number().nullable().optional(),
  /** The version and line it was written on, before later pushes moved it. */
  origin: z
    .object({
      iterationId: z.number(),
      filePath: z.string().nullable(),
      rightLine: z.number().nullable(),
      leftLine: z.number().nullable(),
    })
    .nullable()
    .optional(),
  comments: z.array(prCommentSchema),
});

export type PrThread = z.infer<typeof prThreadSchema>;

const prLabelSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type PrLabel = z.infer<typeof prLabelSchema>;

const pullRequestReviewSchema = z.object({
  pullRequestId: z.number(),
  title: z.string(),
  description: z.string().nullable(),
  sourceRefName: z.string(),
  targetRefName: z.string(),
  createdBy: z.string().nullable(),
  creationDate: z.string().nullable(),
  isDraft: z.boolean(),
  autoComplete: z.boolean().default(false),
  reviewers: z.array(prReviewerSchema),
  labels: z.array(prLabelSchema).default([]),
  threads: z.array(prThreadSchema),
  participants: z.array(mentionCandidateSchema).default([]),
});

export type PullRequestReview = z.infer<typeof pullRequestReviewSchema>;

const prCommitSchema = z.object({
  commitId: z.string(),
  shortCommitId: z.string(),
  comment: z.string(),
  authorName: z.string().nullable(),
  authorDate: z.string().nullable(),
  webUrl: z.string().nullable(),
});

const prCommitsSchema = z.array(prCommitSchema);

export type PrCommit = z.infer<typeof prCommitSchema>;

const prChangedFileSchema = z.object({
  path: z.string(),
  changeType: z.string(),
  originalPath: z.string().nullable(),
  /** Blob id: the same id means the same content, whichever commit it is read at. */
  contentId: z.string().nullable().optional(),
  changeTrackingId: z.number().nullable().optional(),
});

export type PrChangedFile = z.infer<typeof prChangedFileSchema>;

const pullRequestChangesSchema = z.object({
  baseCommitId: z.string().nullable(),
  targetCommitId: z.string().nullable(),
  /** The iteration shown and the one compared with (0: the base), when both sides are iterations. */
  iterationId: z.number().nullable().optional(),
  compareTo: z.number().nullable().optional(),
  files: z.array(prChangedFileSchema),
});

export type PullRequestChanges = z.infer<typeof pullRequestChangesSchema>;

const prStatusResultSchema = z.object({
  status: z.string().nullable(),
  isDraft: z.boolean(),
});
export type PrStatusResult = z.infer<typeof prStatusResultSchema>;

export type PullRequestAction =
  | "abandon"
  | "reactivate"
  | "publish"
  | "draft"
  | "complete"
  | "enableAutoComplete"
  | "cancelAutoComplete";

const prDetailsResultSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
});
export type PrDetailsResult = z.infer<typeof prDetailsResultSchema>;

export type PrLocatorInput = {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
};

/** Builds the PR locator shared by every PR review command. */
export function prLocator(pr: {
  organizationId: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
}): PrLocatorInput {
  return {
    organizationId: pr.organizationId,
    projectId: pr.projectId,
    repositoryId: pr.repositoryId,
    pullRequestId: pr.pullRequestId,
  };
}

export async function searchPrCallerFiles(input: PrLocatorInput, symbol: string, definition: boolean) {
  const raw = await invokeCommand("search_pr_caller_files", { input, symbol, definition });
  return z.object({
    branch: z.string(), commit: z.string(), paths: z.array(z.string()), partial: z.boolean(),
  }).parse(raw);
}

const fileCommitSchema = z.object({
  commitId: z.string(),
  comment: z.string(),
  authorName: z.string().nullable(),
  authorDate: z.string().nullable(),
  pullRequestId: z.number().nullable(),
  pullRequestTitle: z.string().nullable(),
  webUrl: z.string(),
});
export type FileCommit = z.infer<typeof fileCommitSchema>;

/** Commits that changed a file, newest first, starting at `commitId`. */
export async function listFileCommits(
  input: PrLocatorInput & { filePath: string; commitId: string },
): Promise<FileCommit[]> {
  return z.array(fileCommitSchema).parse(await invokeCommand("list_file_commits", { input }));
}

export type ApplySuggestionInput = PrLocatorInput & {
  filePath: string;
  startLine: number;
  endLine: number;
  /** What those lines read now; the command refuses when they have changed. */
  expected: string;
  /** Null deletes the lines. */
  replacement: string | null;
};

/** Commits a suggestion to the source branch; returns the new commit's id. */
export async function applyPullRequestSuggestion(input: ApplySuggestionInput): Promise<string> {
  return z.string().parse(await invokeCommand("apply_pull_request_suggestion", { input }));
}

export type GetPullRequestReviewInput = PrLocatorInput;
export type ListPullRequestChangesInput = PrLocatorInput;
export type ListPullRequestCommitsInput = PrLocatorInput;
export type ListPullRequestWorkItemsInput = PrLocatorInput;

export type GetPullRequestFileDiffInput = PrLocatorInput & {
  filePath: string;
  originalPath?: string | null;
  changeType: string;
  baseCommitId?: string | null;
  targetCommitId?: string | null;
};

export type PrThreadStatus = "active" | "fixed" | "wontFix" | "closed" | "byDesign" | "pending";

export type PostPullRequestCommentInput = PrLocatorInput & {
  threadId?: number;
  content: string;
  filePath?: string;
  rightLine?: number;
  rightLineEnd?: number;
  rightOffset?: number;
  rightOffsetEnd?: number;
  leftLine?: number;
  leftLineEnd?: number;
  leftOffset?: number;
  leftOffsetEnd?: number;
  /** The version the lines belong to; all three or none. */
  iterationId?: number;
  compareTo?: number;
  changeTrackingId?: number;
};

export type SetPullRequestThreadStatusInput = PrLocatorInput & {
  threadId: number;
  status: PrThreadStatus;
};

export type TogglePullRequestCommentLikeInput = PrLocatorInput & {
  threadId: number;
  commentId: number;
  liked: boolean;
};

export type ListPullRequestChangesForRangeInput = PrLocatorInput & {
  iterationId?: number;
  compareTo?: number;
  commitId?: string;
};

const prIterationSchema = z.object({
  id: z.number(),
  description: z.string().nullable(),
  author: z.string().nullable(),
  createdDate: z.string().nullable(),
  baseCommitId: z.string().nullable(),
  targetCommitId: z.string().nullable(),
});
export type PrIteration = z.infer<typeof prIterationSchema>;

const prFileImagesSchema = z.object({
  filePath: z.string(),
  baseDataUrl: z.string().nullable(),
  targetDataUrl: z.string().nullable(),
  baseUnavailableReason: z.string().nullable(),
  targetUnavailableReason: z.string().nullable(),
});
export type PrFileImages = z.infer<typeof prFileImagesSchema>;

export type SubmitPullRequestVoteInput = PrLocatorInput & {
  vote: -10 | -5 | 0 | 5 | 10;
};

export type SearchPullRequestMentionsInput = {
  organizationId?: string;
  query: string;
};

export type EditPullRequestCommentInput = PrLocatorInput & {
  threadId: number;
  commentId: number;
  content: string;
};

export type DeletePullRequestCommentInput = PrLocatorInput & {
  threadId: number;
  commentId: number;
};

export async function getPullRequestReview(
  input: GetPullRequestReviewInput,
): Promise<PullRequestReview> {
  const result = await invokeCommand("get_pull_request_review", { input });
  return pullRequestReviewSchema.parse(result);
}

export async function listPullRequestChanges(
  input: ListPullRequestChangesInput,
): Promise<PullRequestChanges> {
  const result = await invokeCommand("list_pull_request_changes", { input });
  return pullRequestChangesSchema.parse(result);
}

/** Files that changed between the commit last looked at and the current tip. */
export async function listPullRequestChangesSince(
  input: PrLocatorInput & { previousCommitId: string },
): Promise<PullRequestChanges> {
  const result = await invokeCommand("list_pull_request_changes_since", { input });
  return pullRequestChangesSchema.parse(result);
}

export async function listPullRequestIterations(input: PrLocatorInput): Promise<PrIteration[]> {
  const result = await invokeCommand("list_pull_request_iterations", { input });
  return z.array(prIterationSchema).parse(result);
}

export async function listPullRequestChangesForRange(
  input: ListPullRequestChangesForRangeInput,
): Promise<PullRequestChanges> {
  const result = await invokeCommand("list_pull_request_changes_for_range", { input });
  return pullRequestChangesSchema.parse(result);
}

export async function getPullRequestFileImages(
  input: GetPullRequestFileDiffInput,
): Promise<PrFileImages> {
  const result = await invokeCommand("get_pull_request_file_images", { input });
  return prFileImagesSchema.parse(result);
}

export async function togglePullRequestCommentLike(
  input: TogglePullRequestCommentLikeInput,
): Promise<PrThread> {
  const result = await invokeCommand("toggle_pull_request_comment_like", { input });
  return prThreadSchema.parse(result);
}

const prPolicySchema = z.object({
  name: z.string(),
  /** approved | rejected | running | queued | broken */
  status: z.string(),
  isBlocking: z.boolean(),
  minimumApproverCount: z.number().nullable(),
});
export type PrPolicy = z.infer<typeof prPolicySchema>;

/** Branch policies evaluated for the pull request, unmet ones first. */
export async function listPullRequestPolicies(input: PrLocatorInput): Promise<PrPolicy[]> {
  const result = await invokeCommand("list_pull_request_policies", { input });
  return z.array(prPolicySchema).parse(result);
}

export async function listPullRequestCommits(
  input: ListPullRequestCommitsInput,
): Promise<PrCommit[]> {
  const result = await invokeCommand("list_pull_request_commits", { input });
  return prCommitsSchema.parse(result);
}

/** Ids of the work items linked to the pull request (Development section). */
export async function listPullRequestWorkItems(
  input: ListPullRequestWorkItemsInput,
): Promise<number[]> {
  const result = await invokeCommand("list_pull_request_work_items", { input });
  return z.array(z.number()).parse(result);
}

export async function getPullRequestFileDiff(
  input: GetPullRequestFileDiffInput,
): Promise<PrFileDiff> {
  const result = await invokeCommand("get_pull_request_file_diff", { input });
  return prFileDiffSchema.parse(result);
}

export async function postPullRequestComment(
  input: PostPullRequestCommentInput,
): Promise<PrThread> {
  const result = await invokeCommand("post_pull_request_comment", { input });
  return prThreadSchema.parse(result);
}

export async function setPullRequestThreadStatus(
  input: SetPullRequestThreadStatusInput,
): Promise<PrThread> {
  const result = await invokeCommand("set_pull_request_thread_status", { input });
  return prThreadSchema.parse(result);
}

export async function submitPullRequestVote(
  input: SubmitPullRequestVoteInput,
): Promise<PrReviewer> {
  const result = await invokeCommand("submit_pull_request_vote", { input });
  return prReviewerSchema.parse(result);
}

export async function updatePullRequest(input: {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  action: PullRequestAction;
  mergeStrategy?: string;
  deleteSourceBranch?: boolean;
  transitionWorkItems?: boolean;
}): Promise<PrStatusResult> {
  const result = await invokeCommand("update_pull_request", { input });
  return prStatusResultSchema.parse(result);
}

export async function setPullRequestReviewerRequired(input: {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  reviewerId: string;
  isRequired: boolean;
}): Promise<void> {
  await invokeCommand("set_pull_request_reviewer_required", { input });
}

// Adds a label (tag) to a pull request; the label definition is created if new.
export async function addPullRequestLabel(input: {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  name: string;
}): Promise<PrLabel> {
  const result = await invokeCommand("add_pull_request_label", { input });
  return prLabelSchema.parse(result);
}

export async function removePullRequestLabel(input: {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  labelId: string;
}): Promise<void> {
  await invokeCommand("remove_pull_request_label", { input });
}

// Adds a reviewer to a pull request; omit reviewerId to add the signed-in user.
export async function addPullRequestReviewer(input: {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  reviewerId?: string;
  isRequired?: boolean;
}): Promise<void> {
  await invokeCommand("add_pull_request_reviewer", { input });
}

export async function removePullRequestReviewer(input: {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  reviewerId: string;
}): Promise<void> {
  await invokeCommand("remove_pull_request_reviewer", { input });
}

export async function updatePullRequestDetails(input: {
  organizationId?: string;
  projectId: string;
  repositoryId: string;
  pullRequestId: number;
  title: string;
  description?: string;
}): Promise<PrDetailsResult> {
  const result = await invokeCommand("update_pull_request_details", { input });
  return prDetailsResultSchema.parse(result);
}

export async function searchPullRequestMentions(
  input: SearchPullRequestMentionsInput,
): Promise<MentionCandidate[]> {
  const result = await invokeCommand("search_pull_request_mentions", { input });
  return mentionCandidatesSchema.parse(result);
}

export async function editPullRequestComment(
  input: EditPullRequestCommentInput,
): Promise<PrThread> {
  const result = await invokeCommand("edit_pull_request_comment", { input });
  return prThreadSchema.parse(result);
}

export async function deletePullRequestComment(
  input: DeletePullRequestCommentInput,
): Promise<void> {
  await invokeCommand("delete_pull_request_comment", { input });
}
