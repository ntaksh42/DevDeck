import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import { changeLetter, isGenerated } from "./fileTree";
import { matchFile, parseSearch } from "./searchQuery";

/** Which comment threads the review shows, as the web UI's comment filter. */
export type CommentFilter = "all" | "active" | "resolved" | "hidden";

export const COMMENT_FILTERS: { value: CommentFilter; label: string }[] = [
  { value: "all", label: "All comments" },
  { value: "active", label: "Active comments" },
  { value: "resolved", label: "Resolved comments" },
  { value: "hidden", label: "Hide comments" },
];

export const CHANGE_KINDS = [
  { letter: "A", label: "Added" },
  { letter: "M", label: "Modified" },
  { letter: "D", label: "Deleted" },
  { letter: "R", label: "Renamed" },
] as const;

export type FileFilter = {
  /** Text the path must contain (case ignored). */
  query: string;
  status: "All" | "Unviewed" | "Viewed";
  /** Change letters to keep; empty keeps every kind. */
  kinds: ReadonlySet<string>;
  /** Keep only files that have a thread the comment filter shows. */
  withComments: boolean;
  comments: CommentFilter;
  /** Only files changed since the last review. */
  newOnly?: boolean;
  unresolvedOnly?: boolean;
  hideTests?: boolean;
  hideGenerated?: boolean;
  sort?: FileSort;
  /** No folder headings; with a query the best match comes first. */
  flat?: boolean;
};

export type FileSort = "folder" | "lines" | "comments";

export const EMPTY_FILE_FILTER: FileFilter = { query: "", status: "All", kinds: new Set(), withComments: false, comments: "all" };

/** Whether the comment filter shows this thread. System-only threads are never shown. */
export function isThreadShown(thread: PrThread, filter: CommentFilter): boolean {
  if (!thread.comments.some((comment) => !comment.isSystem)) return false;
  if (filter === "hidden") return false;
  if (filter === "active") return !thread.isResolved;
  if (filter === "resolved") return thread.isResolved;
  return true;
}

/** Tells how many active comments a file has; the threads are only walked once. */
export function activeCommentCounter(threads: PrThread[]): (file: PrChangedFile) => number {
  const counts = new Map<string, number>();
  for (const thread of threads) {
    if (thread.filePath && isThreadShown(thread, "active")) counts.set(thread.filePath, (counts.get(thread.filePath) ?? 0) + 1);
  }
  return (file) => counts.get(file.path) ?? 0;
}

const TEST_PATH =
  /(?:[._](?:tests?|specs?)\.[^/]+$)|(?:^|\/)test_[^/]+\.py$|(?:^|\/)(?:(?:[^/]+\.)?(?:(?:unit|integration|functional|acceptance|e2e|smoke|component|contract)?tests?|specs?)|__tests__|e2e)\//i;
// PascalCase suffixes are case-sensitive so ordinary words like Contest.cs or Latest.java stay visible.
const TEST_CLASS_FILE = /(?:Tests?|Specs?)\.(?:cs|fs|vb|java|kt|scala)$/;

function isTestPath(path: string): boolean {
  return TEST_PATH.test(path) || TEST_CLASS_FILE.test(path);
}

export function isFileFilterActive(filter: FileFilter): boolean {
  return filterConditions(filter).length > 0;
}

/** What is narrowing the list, in words. */
export function filterConditions(filter: FileFilter): string[] {
  return [
    filter.query.trim() ? `name "${filter.query.trim()}"` : "",
    filter.status !== "All" ? filter.status : "",
    filter.kinds.size > 0 ? CHANGE_KINDS.filter(({ letter }) => filter.kinds.has(letter)).map(({ label }) => label).join(" or ") : "",
    filter.withComments ? "with comments" : "",
    filter.newOnly ? "new since my last review" : "",
    filter.unresolvedOnly ? "unresolved comments" : "",
    filter.hideTests ? "tests hidden" : "",
    filter.hideGenerated ? "generated files hidden" : "",
  ].filter(Boolean);
}

export function filterFiles(files: PrChangedFile[], filter: FileFilter, threads: PrThread[], since?: ReadonlySet<string>): PrChangedFile[] {
  const query = parseSearch(filter.query);
  // With comments hidden in the diff, "With comments" still means the files that have some.
  const comments = filter.comments === "hidden" ? "all" : filter.comments;
  const pathsWith = (shown: (thread: PrThread) => boolean) =>
    new Set(threads.filter((thread) => thread.filePath && shown(thread)).map((thread) => thread.filePath));
  const commented = pathsWith((thread) => isThreadShown(thread, comments));
  const unresolved = pathsWith((thread) => isThreadShown(thread, "active"));
  const kept = files.flatMap((file) => {
    const match = matchFile(file, query);
    if (!match) return [];
    if (filter.kinds.size > 0 && !filter.kinds.has(changeLetter(file.changeType).letter)) return [];
    if (filter.withComments && !commented.has(file.path)) return [];
    if (filter.unresolvedOnly && !unresolved.has(file.path)) return [];
    if (filter.newOnly && since && !since.has(file.path)) return [];
    if (filter.hideTests && isTestPath(file.path)) return [];
    if (filter.hideGenerated && isGenerated(file.path)) return [];
    return [{ file, match }];
  });
  // Scattered letters count only when nothing matches as written.
  const strong = kept.filter((entry) => !entry.match.weak);
  return (strong.length ? strong : kept).map((entry) => entry.file);
}

export type QuickOpenOrder = { recent?: string[]; isViewed?: (file: PrChangedFile) => boolean };

/**
 * Go to file: the best match first, generated files after the others. With no
 * query, the files opened last, then those not yet viewed.
 */
export function quickOpenMatches(files: PrChangedFile[], query: string, limit = 50, order: QuickOpenOrder = {}): PrChangedFile[] {
  return rankFiles(files, query, order).slice(0, limit);
}

export function rankFiles(files: PrChangedFile[], query: string, { recent = [], isViewed }: QuickOpenOrder = {}): PrChangedFile[] {
  const parsed = parseSearch(query);
  const empty = parsed.terms.length === 0;
  const rank = (file: PrChangedFile) => {
    if (!empty) return 0;
    const at = recent.indexOf(file.path);
    return at >= 0 ? at : recent.length + Number(isViewed?.(file) ?? false);
  };
  return files
    .flatMap((file) => {
      const match = matchFile(file, parsed);
      return match ? [{ file, score: match.score - (isGenerated(file.path) ? 100000 : 0), rank: rank(file) }] : [];
    })
    .sort((a, b) => a.rank - b.rank || (empty ? 0 : b.score - a.score))
    .map((entry) => entry.file);
}
