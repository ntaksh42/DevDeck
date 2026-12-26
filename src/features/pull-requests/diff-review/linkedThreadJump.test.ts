import { describe, expect, it } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import type { DiffLine } from "./diffModel";
import { linkedThreadJump } from "./useDiffPosition";

const lines = [1, 2, 3].map((line) => ({ kind: "context" as const, baseLine: line, targetLine: line, text: "" })) satisfies DiffLine[];
const at = (threads: [number, number][], line: number | null) => {
  const jump = linkedThreadJump({ id: 9, filePath: "/a.ts", line });
  if (jump.kind !== "find") throw new Error("not a search");
  return jump.find(lines, new Map(threads.map(([index, id]) => [index, [{ id } as PrThread]])));
};

describe("linkedThreadJump", () => {
  it("goes to the thread, wherever it moved to", () => expect(at([[0, 4], [2, 9]], 1)).toBe(2));
  it("falls back to the line when the thread is hidden", () => expect(at([[0, 4]], 2)).toBe(1));
  it("stays put when neither is in the file", () => {
    expect(at([], 40)).toBeNull();
    expect(at([], null)).toBeNull();
  });
});
