import { describe, expect, it } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import { filterThreads, threadAuthors, threadInvolvesMe } from "./usePrCommentFilter";

function thread(id: number, isResolved: boolean, comments: Array<{ author: string; isMine?: boolean; content?: string }>): PrThread {
  return {
    id, status: isResolved ? "closed" : "active", isResolved, filePath: null, rightLine: null, rightLineEnd: null, leftLine: null, leftLineEnd: null,
    comments: comments.map((c, i) => ({
      id: i + 1, parentCommentId: null, content: c.content ?? "", author: c.author,
      publishedDate: null, isSystem: false, isMine: c.isMine ?? false, likesCount: 0, isLikedByMe: false,
    })),
  };
}

const threads = [
  thread(1, false, [{ author: "Riley", content: "@<ABC-1> please check" }]),
  thread(2, true, [{ author: "Alice" }, { author: "Me", isMine: true }]),
  thread(3, false, [{ author: "Alice" }]),
];

describe("comment filter", () => {
  it("filters by status", () => {
    const ids = (status: "all" | "active" | "resolved") =>
      filterThreads(threads, { status, mine: false, author: null }, null).map((t) => t.id);
    expect(ids("active")).toEqual([1, 3]);
    expect(ids("resolved")).toEqual([2]);
    expect(ids("all")).toEqual([1, 2, 3]);
  });

  it("treats my comments and mentions of me as involving me", () => {
    expect(threadInvolvesMe(threads[0], "abc-1")).toBe(true);
    expect(threadInvolvesMe(threads[1], null)).toBe(true);
    expect(threadInvolvesMe(threads[2], "abc-1")).toBe(false);
  });

  it("combines status, involvement and author", () => {
    expect(filterThreads(threads, { status: "all", mine: true, author: null }, "abc-1").map((t) => t.id)).toEqual([1, 2]);
    expect(filterThreads(threads, { status: "active", mine: false, author: "Alice" }, null).map((t) => t.id)).toEqual([3]);
    expect(threadAuthors(threads)).toEqual(["Alice", "Me", "Riley"]);
  });
});
