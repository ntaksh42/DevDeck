import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import { changeLetter } from "./fileTree";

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
};

export const EMPTY_FILE_FILTER: FileFilter = { query: "", status: "All", kinds: new Set(), withComments: false, comments: "all" };

/** Whether the comment filter shows this thread. System-only threads are never shown. */
export function isThreadShown(thread: PrThread, filter: CommentFilter): boolean {
  if (!thread.comments.some((comment) => !comment.isSystem)) return false;
  if (filter === "hidden") return false;
  if (filter === "active") return !thread.isResolved;
  if (filter === "resolved") return thread.isResolved;
  return true;
}

export function isFileFilterActive(filter: FileFilter): boolean {
  return filter.status !== "All" || filter.query.trim() !== "" || filter.kinds.size > 0 || filter.withComments;
}

export function filterFiles(files: PrChangedFile[], filter: FileFilter, threads: PrThread[]): PrChangedFile[] {
  const query = filter.query.trim().toLowerCase();
  const commented = new Set(
    threads.filter((thread) => thread.filePath && isThreadShown(thread, filter.comments)).map((thread) => thread.filePath),
  );
  return files.filter((file) => {
    if (query && !file.path.toLowerCase().includes(query) && !file.originalPath?.toLowerCase().includes(query)) return false;
    if (filter.kinds.size > 0 && !filter.kinds.has(changeLetter(file.changeType).letter)) return false;
    if (filter.withComments && !commented.has(file.path)) return false;
    return true;
  });
}

/**
 * Quick-open ranking: every query character must appear in the path in order.
 * Matches in the file name, consecutive runs and earlier starts rank higher.
 * Returns null when the path does not match.
 */
export function quickOpenScore(path: string, query: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const p = path.toLowerCase();
  const nameStart = p.lastIndexOf("/") + 1;
  const direct = p.indexOf(q, nameStart);
  if (direct >= 0) return 1000 - direct;
  let score = 0;
  let at = 0;
  let previous = -2;
  for (const char of q) {
    const found = p.indexOf(char, at);
    if (found < 0) return null;
    score += found === previous + 1 ? 5 : 1;
    if (found >= nameStart) score += 2;
    previous = found;
    at = found + 1;
  }
  return score;
}

export function quickOpenMatches(files: PrChangedFile[], query: string, limit = 50): PrChangedFile[] {
  return files
    .map((file) => ({ file, score: quickOpenScore(file.path, query) }))
    .filter((entry): entry is { file: PrChangedFile; score: number } => entry.score != null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.file);
}
