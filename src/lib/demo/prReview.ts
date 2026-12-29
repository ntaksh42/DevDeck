import type {
  DeletePullRequestCommentInput,
  EditPullRequestCommentInput,
  GetPullRequestFileDiffInput,
  ListPullRequestChangesForRangeInput,
  PostPullRequestCommentInput,
  PrChangedFile,
  PrCommit,
  PrFileDiff,
  PrFileImages,
  PrIteration,
  PrReviewer,
  PrThread,
  SetPullRequestThreadStatusInput,
  TogglePullRequestCommentLikeInput,
} from "@/lib/azdoCommands";
import { SHOWCASE_PR, showcaseContent, showcaseFiles, showcaseThreads } from "./prDiffShowcase";
import { demoMentionCandidates } from "./workItemFields";

let demoPrThreadSeq = 100;
const demoPrThreads = new Map<number, PrThread[]>();
const demoReviewerOverrides = new Map<number, Map<string, boolean | null>>();

export function setDemoPrReviewer(prId: number, reviewerId: string, required: boolean | null): void {
  const overrides = demoReviewerOverrides.get(prId) ?? new Map<string, boolean | null>();
  overrides.set(reviewerId, required);
  demoReviewerOverrides.set(prId, overrides);
}

export function demoReviewersFor(prId: number, myVote: number, myIsRequired: boolean): PrReviewer[] {
  const reviewers = new Map([
    ["demo-user", { displayName: "Demo User", isRequired: myIsRequired, vote: myVote, isMe: true }],
    ["riley-reviewer", { displayName: "Riley Reviewer", isRequired: false, vote: 10, isMe: false }],
  ]);
  for (const [id, isRequired] of demoReviewerOverrides.get(prId) ?? []) {
    if (isRequired === null) {
      reviewers.delete(id);
      continue;
    }
    const existing = reviewers.get(id);
    reviewers.set(id, {
      displayName: existing?.displayName ?? demoMentionCandidates().find((person) => person.id === id)?.displayName ?? id,
      isRequired,
      vote: existing?.vote ?? 0,
      isMe: existing?.isMe ?? false,
    });
  }
  return Array.from(reviewers, ([id, reviewer]) => ({
    id, ...reviewer, voteLabel: demoVoteLabel(reviewer.vote),
  }));
}

export function demoVoteLabel(vote: number): string {
  switch (vote) {
    case 10:
      return "Approved";
    case 5:
      return "Approved w/ Suggestions";
    case -5:
      return "Waiting";
    case -10:
      return "Rejected";
    default:
      return "No Vote";
  }
}

export function demoThreadsFor(pullRequestId: number): PrThread[] {
  const existing = demoPrThreads.get(pullRequestId);
  if (existing) return existing;
  const threads: PrThread[] = [
    {
      id: 1,
      status: "active",
      isResolved: false,
      // On the `??` default in DEMO_DIFF_TARGET, so the Inbox shows real code.
      filePath: "/src/app/dashboard.ts",
      rightLine: 7,
      rightLineEnd: null,
      leftLine: null,
      leftLineEnd: null,
      comments: [
        {
          id: 1,
          parentCommentId: 0,
          content: "Could you add a test for the empty case?",
          author: "Riley Reviewer",
          publishedDate: "2026-05-22T09:00:00Z",
          isSystem: false,
          isMine: false,
          likesCount: 1,
          isLikedByMe: false,
        },
      ],
    },
    {
      id: 2,
      status: "fixed",
      isResolved: true,
      filePath: "/src/app/dashboard.ts",
      rightLine: 2,
      rightLineEnd: null,
      leftLine: null,
      leftLineEnd: null,
      comments: [
        {
          id: 1,
          parentCommentId: 0,
          content: "This constant should be configurable.",
          author: "Riley Reviewer",
          publishedDate: "2026-05-21T15:00:00Z",
          isSystem: false,
          isMine: false,
          likesCount: 0,
          isLikedByMe: false,
        },
        {
          id: 2,
          parentCommentId: 1,
          content: "Fixed in the latest iteration.",
          author: "Demo User",
          publishedDate: "2026-05-22T10:00:00Z",
          isSystem: false,
          isMine: true,
          likesCount: 1,
          isLikedByMe: true,
        },
      ],
    },
    {
      id: 3,
      status: null,
      isResolved: false,
      filePath: null,
      rightLine: null,
      rightLineEnd: null,
      leftLine: null,
      leftLineEnd: null,
      comments: [
        {
          id: 1,
          parentCommentId: 0,
          content: "Riley Reviewer voted 10",
          author: "Riley Reviewer",
          publishedDate: "2026-05-20T12:00:00Z",
          isSystem: true,
          isMine: false,
          likesCount: 0,
          isLikedByMe: false,
        },
      ],
    },
  ];
  if (pullRequestId === SHOWCASE_PR) threads.push(...showcaseThreads());
  demoPrThreads.set(pullRequestId, threads);
  return threads;
}

// Per-PR changed files so the multi-select conflict-overlap warning has
// something to detect in browser/demo mode. PRs share `/src/app/dashboard.ts`
// to produce a visible overlap; odd PR ids also share a config file.
export function demoPrFilesFor(pullRequestId: number): PrChangedFile[] {
  const files: PrChangedFile[] = [
    { path: "/src/app/dashboard.ts", changeType: "edit", originalPath: null },
    { path: `/src/app/feature-${pullRequestId}.ts`, changeType: "add", originalPath: null },
  ];
  if (pullRequestId % 2 === 1) {
    files.push({ path: "/src/app/config.ts", changeType: "edit", originalPath: null });
  }
  if (pullRequestId === SHOWCASE_PR) files.push(...showcaseFiles());
  return files.map((file) => ({ contentId: `blob${file.path}`, ...file }));
}

export const DEMO_DIFF_BASE = `import { fetchData } from "./api";
import { Logger } from "./logger";

const logger = new Logger("dashboard");

export function loadDashboard() {
  const refreshIntervalMs = 30000;
  logger.info("loading dashboard");
  return fetchData(refreshIntervalMs);
}

// The widgets below stay unchanged across iterations, so a reviewer can fold
// this section away while focusing on the edited code above and below it.
export const widgets = [
  { id: "cpu", label: "CPU" },
  { id: "memory", label: "Memory" },
  { id: "disk", label: "Disk" },
  { id: "network", label: "Network" },
  { id: "errors", label: "Errors" },
  { id: "latency", label: "Latency" },
  { id: "throughput", label: "Throughput" },
];

export function summarize(widgetId: string) {
  const widget = widgets.find((candidate) => candidate.id === widgetId);
  return widget ? widget.label : "unknown";
}
`;

export const demoPrCommits: PrCommit[] = [
  {
    commitId: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    shortCommitId: "a1b2c3d4",
    comment: "Make the refresh interval configurable",
    authorName: "Avery Author",
    authorDate: "2026-05-22T10:00:00Z",
    webUrl:
      "https://dev.azure.com/contoso/platform/_git/api-gateway/commit/a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
  },
  {
    commitId: "b2c3d4e5f60718293a4b5c6d7e8f901234567890",
    shortCommitId: "b2c3d4e5",
    comment: "Extract useDashboardData hook",
    authorName: "Avery Author",
    authorDate: "2026-05-21T16:30:00Z",
    webUrl:
      "https://dev.azure.com/contoso/platform/_git/api-gateway/commit/b2c3d4e5f60718293a4b5c6d7e8f901234567890",
  },
  {
    commitId: "c3d4e5f60718293a4b5c6d7e8f90123456789012",
    shortCommitId: "c3d4e5f6",
    comment: "Remove the legacy dashboard loader",
    authorName: "Avery Author",
    authorDate: "2026-05-20T09:15:00Z",
    webUrl:
      "https://dev.azure.com/contoso/platform/_git/api-gateway/commit/c3d4e5f60718293a4b5c6d7e8f90123456789012",
  },
];

export const DEMO_DIFF_TARGET = `import { fetchData } from "./api";
import { Logger } from "./logger";

const logger = new Logger("dashboard");

export function loadDashboard(options: DashboardOptions) {
  const refreshIntervalMs = options.refreshIntervalMs ?? 30000;
  logger.info("loading dashboard");
  return fetchData(refreshIntervalMs);
}

// The widgets below stay unchanged across iterations, so a reviewer can fold
// this section away while focusing on the edited code above and below it.
export const widgets = [
  { id: "cpu", label: "CPU" },
  { id: "memory", label: "Memory" },
  { id: "disk", label: "Disk" },
  { id: "network", label: "Network" },
  { id: "errors", label: "Errors" },
  { id: "latency", label: "Latency" },
  { id: "throughput", label: "Throughput" },
];

export function summarize(widgetId: string) {
  const widget = widgets.find((candidate) => candidate.id === widgetId);
  return widget ? \`\${widget.label} — a deliberately long, unchanged-but-reflowed descriptive suffix that shows how split view now wraps very long lines instead of clipping them\` : "unknown";
}
`;

export function demoPrFileDiff(input: GetPullRequestFileDiffInput | undefined): PrFileDiff {
  const filePath = input?.filePath ?? "";
  if (filePath.endsWith(".png")) {
    return {
      filePath,
      baseContent: null,
      targetContent: null,
      baseUnavailableReason: null,
      targetUnavailableReason: "binary",
    };
  }
  const showcase = showcaseContent(filePath, input?.targetCommitId);
  if (showcase !== undefined) {
    const base = input?.changeType === "add" ? null : (showcaseContent(filePath, input?.baseCommitId) ?? null);
    const missing = showcase === null ? "missing" : null;
    return { filePath, baseContent: base, targetContent: showcase, baseUnavailableReason: null, targetUnavailableReason: missing };
  }
  const tokens = (input?.changeType ?? "edit")
    .toLowerCase()
    .split(",")
    .map((token) => token.trim());
  const isAdd = tokens.includes("add") || tokens.includes("undelete");
  const isDelete = tokens.includes("delete");
  return {
    filePath,
    baseContent: isAdd ? null : DEMO_DIFF_BASE,
    targetContent: isDelete ? null : filePath === "/src/start.ts"
      ? "export function start(options) {\n  return loadDashboard(options);\n}"
      : filePath.includes("/feature-") ? DEMO_DIFF_TARGET + "\nloadDashboard({});" : DEMO_DIFF_TARGET,
    baseUnavailableReason: null,
    targetUnavailableReason: null,
  };
}

const demoCommentSequence = new WeakMap<PrThread, number>();

export function demoPostPrComment(input: PostPullRequestCommentInput): PrThread {
  const threads = demoThreadsFor(input.pullRequestId);
  if (input.threadId != null) {
    const thread = threads.find((candidate) => candidate.id === input.threadId);
    if (!thread) throw new Error(`thread not found: ${input.threadId}`);
    const id = (demoCommentSequence.get(thread) ?? Math.max(0, ...thread.comments.map((comment) => comment.id))) + 1;
    demoCommentSequence.set(thread, id);
    thread.comments.push({
      id,
      parentCommentId: thread.comments[0]?.id ?? 0,
      content: input.content,
      author: "Demo User",
      publishedDate: new Date().toISOString(),
      isSystem: false,
      isMine: true,
      likesCount: 0,
      isLikedByMe: false,
    });
    return thread;
  }
  const thread: PrThread = {
    id: ++demoPrThreadSeq,
    status: "active",
    isResolved: false,
    filePath: input.filePath ?? null,
    rightLine: input.rightLine ?? null,
    rightLineEnd: input.rightLineEnd ?? null,
    rightOffset: input.rightOffset ?? null,
    rightOffsetEnd: input.rightOffsetEnd ?? null,
    leftLine: input.leftLine ?? null,
    leftLineEnd: input.leftLineEnd ?? null,
    leftOffset: input.leftOffset ?? null,
    leftOffsetEnd: input.leftOffsetEnd ?? null,
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        content: input.content,
        author: "Demo User",
        publishedDate: new Date().toISOString(),
        isSystem: false,
        isMine: true,
        likesCount: 0,
        isLikedByMe: false,
      },
    ],
  };
  threads.unshift(thread);
  return thread;
}

export function demoEditPrComment(input: EditPullRequestCommentInput): PrThread {
  const thread = demoThreadsFor(input.pullRequestId).find(
    (candidate) => candidate.id === input.threadId,
  );
  if (!thread) throw new Error(`thread not found: ${input.threadId}`);
  const comment = thread.comments.find((candidate) => candidate.id === input.commentId);
  if (comment) comment.content = input.content;
  return thread;
}

export function demoDeletePrComment(input: DeletePullRequestCommentInput): null {
  const threads = demoThreadsFor(input.pullRequestId);
  const index = threads.findIndex((candidate) => candidate.id === input.threadId);
  if (index >= 0) {
    const thread = threads[index];
    demoCommentSequence.set(thread, demoCommentSequence.get(thread) ?? Math.max(0, ...thread.comments.map((comment) => comment.id)));
    thread.comments = thread.comments.filter((candidate) => candidate.id !== input.commentId);
    if (thread.comments.length === 0) threads.splice(index, 1);
  }
  return null;
}

export function demoSetPrThreadStatus(input: SetPullRequestThreadStatusInput): PrThread {
  const thread = demoThreadsFor(input.pullRequestId).find(
    (candidate) => candidate.id === input.threadId,
  );
  if (!thread) throw new Error(`thread not found: ${input.threadId}`);
  thread.status = input.status;
  thread.isResolved = ["closed", "fixed", "wontFix", "byDesign"].includes(input.status);
  return thread;
}

export function demoTogglePrCommentLike(input: TogglePullRequestCommentLikeInput): PrThread {
  const thread = demoThreadsFor(input.pullRequestId).find(
    (candidate) => candidate.id === input.threadId,
  );
  if (!thread) throw new Error(`thread not found: ${input.threadId}`);
  const comment = thread.comments.find((candidate) => candidate.id === input.commentId);
  if (comment && comment.isLikedByMe !== input.liked) {
    comment.isLikedByMe = input.liked;
    comment.likesCount = Math.max(0, comment.likesCount + (input.liked ? 1 : -1));
  }
  return thread;
}

export function demoPrIterationsFor(): PrIteration[] {
  return [
    {
      id: 1,
      description: "Initial push",
      author: "Avery Author",
      createdDate: "2026-05-20T09:15:00Z",
      baseCommitId: "demo-base",
      targetCommitId: "c3d4e5f60718293a4b5c6d7e8f90123456789012",
    },
    {
      id: 2,
      description: "Make refresh interval configurable",
      author: "Avery Author",
      createdDate: "2026-05-22T10:00:00Z",
      baseCommitId: "demo-base",
      targetCommitId: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    },
  ];
}

export function demoPrChangesForRange(input: ListPullRequestChangesForRangeInput | undefined) {
  const prId = input?.pullRequestId ?? 0;
  const all = demoPrFilesFor(prId);
  if (input?.commitId) {
    return {
      baseCommitId: `parent-of-${input.commitId.slice(0, 8)}`,
      targetCommitId: input.commitId,
      files: all.slice(0, 1),
    };
  }
  const iterations = demoPrIterationsFor();
  const iteration = iterations.find(({ id }) => id === input?.iterationId) ?? iterations[iterations.length - 1];
  const previous = iterations.find(({ id }) => id === input?.compareTo);
  return {
    baseCommitId: previous?.targetCommitId ?? iteration.baseCommitId,
    targetCommitId: iteration.targetCommitId,
    iterationId: iteration.id,
    compareTo: previous?.id ?? 0,
    files: previous ? all.slice(0, 1) : iteration.id === 1 ? all.slice(0, 2) : all,
  };
}

const DEMO_IMG_BASE =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='120'><rect width='240' height='120' fill='%23fee2e2'/><text x='120' y='66' text-anchor='middle' font-family='sans-serif' font-size='16' fill='%23991b1b'>Before</text></svg>";
const DEMO_IMG_TARGET =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='240' height='120'><rect width='240' height='120' fill='%23dcfce7'/><text x='120' y='66' text-anchor='middle' font-family='sans-serif' font-size='16' fill='%23166534'>After</text></svg>";

export function demoPrFileImages(input: GetPullRequestFileDiffInput | undefined): PrFileImages {
  const filePath = input?.filePath ?? "";
  const isAdd = (input?.changeType ?? "").toLowerCase().includes("add");
  const isDelete = (input?.changeType ?? "").toLowerCase().includes("delete");
  return {
    filePath,
    baseDataUrl: isAdd ? null : DEMO_IMG_BASE,
    targetDataUrl: isDelete ? null : DEMO_IMG_TARGET,
    baseUnavailableReason: null,
    targetUnavailableReason: null,
  };
}
