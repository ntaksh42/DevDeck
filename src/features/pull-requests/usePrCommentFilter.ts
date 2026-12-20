import { useEffect, useMemo, useState } from "react";
import type { PrReviewer, PrThread } from "@/lib/azdoCommands";
import { readStoredJson, writeStoredJson } from "@/lib/storage";

export type CommentStatusFilter = "all" | "active" | "resolved";

const STORAGE_KEY = "azdodeck:view:prCommentFilter:v1";

type StoredFilter = { status: CommentStatusFilter; mine: boolean };

function loadFilter(): StoredFilter {
  return readStoredJson<StoredFilter>(
    STORAGE_KEY,
    (raw) => {
      if (!raw || typeof raw !== "object") return undefined;
      const { status, mine } = raw as Record<string, unknown>;
      return {
        status: status === "active" || status === "resolved" ? status : "all",
        mine: mine === true,
      };
    },
    { status: "all", mine: false },
  );
}

/** A thread "involves me" when I wrote in it or it mentions me (`@<my id>`). */
export function threadInvolvesMe(thread: PrThread, myId: string | null | undefined): boolean {
  const mention = myId ? `@<${myId.toLowerCase()}>` : null;
  return thread.comments.some(
    (comment) =>
      !comment.isSystem &&
      (comment.isMine || (mention !== null && (comment.content ?? "").toLowerCase().includes(mention))),
  );
}

export function threadAuthors(threads: PrThread[]): string[] {
  const names = new Set<string>();
  for (const thread of threads) {
    for (const comment of thread.comments) {
      if (!comment.isSystem && comment.author) names.add(comment.author);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

export function filterThreads(
  threads: PrThread[],
  filter: { status: CommentStatusFilter; mine: boolean; author: string | null },
  myId: string | null | undefined,
): PrThread[] {
  return threads.filter((thread) => {
    if (filter.status === "active" && thread.isResolved) return false;
    if (filter.status === "resolved" && !thread.isResolved) return false;
    if (filter.mine && !threadInvolvesMe(thread, myId)) return false;
    if (filter.author && !thread.comments.some((c) => !c.isSystem && c.author === filter.author)) return false;
    return true;
  });
}

/**
 * Status and "involves me" are remembered app-wide; the author only applies to
 * the PR it was picked on (another PR rarely has the same people).
 */
export function usePrCommentFilter(threads: PrThread[], reviewers: PrReviewer[], prKey: string) {
  const [stored, setStored] = useState(loadFilter);
  const [author, setAuthor] = useState<string | null>(null);
  useEffect(() => setAuthor(null), [prKey]);
  const myId = reviewers.find((reviewer) => reviewer.isMe)?.id ?? null;
  const authors = useMemo(() => threadAuthors(threads), [threads]);
  const filter = { ...stored, author: author && authors.includes(author) ? author : null };
  const visible = useMemo(
    () => filterThreads(threads, filter, myId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threads, filter.status, filter.mine, filter.author, myId],
  );
  const counts = useMemo(() => {
    const resolved = threads.filter((thread) => thread.isResolved).length;
    return { active: threads.length - resolved, resolved };
  }, [threads]);

  function update(next: Partial<StoredFilter>) {
    setStored((current) => {
      const merged = { ...current, ...next };
      writeStoredJson(STORAGE_KEY, merged);
      return merged;
    });
  }

  return {
    filter,
    visible,
    counts,
    authors,
    isFiltered: filter.status !== "all" || filter.mine || filter.author !== null,
    setStatus: (status: CommentStatusFilter) => update({ status }),
    setMine: (mine: boolean) => update({ mine }),
    setAuthor,
    clear: () => {
      update({ status: "all", mine: false });
      setAuthor(null);
    },
  };
}

export type PrCommentFilterState = ReturnType<typeof usePrCommentFilter>;
