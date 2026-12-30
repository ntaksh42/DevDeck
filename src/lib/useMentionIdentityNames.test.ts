import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractMentionIds, useMentionIdentityNames } from "./useMentionIdentityNames";

const resolve = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", () => ({ resolveMentionIdentities: resolve }));

const ID = "9CE68702-0694-6EF4-B9FA-0F3143502233";

beforeEach(() => void resolve.mockReset());

describe("extractMentionIds", () => {
  it("collects lower-cased unique guids from raw and escaped mentions", () => {
    expect(extractMentionIds([`hi @<${ID}>`, `&lt;p&gt;@&lt;${ID.toLowerCase()}&gt;`, null])).toEqual([
      ID.toLowerCase(),
    ]);
  });

  it("ignores mention tokens that are not guids", () => {
    expect(extractMentionIds(["@<user-reviewer> and @Name"])).toEqual([]);
  });
});

it("asks for an id once and gives the name to every view that shows it", async () => {
  resolve.mockResolvedValue([{ id: ID, displayName: "Sam" }]);
  const texts = [`hi @<${ID}>`];
  const first = renderHook(() => useMentionIdentityNames("org", texts));
  const second = renderHook(() => useMentionIdentityNames("org", texts));
  await waitFor(() => expect(second.result.current.get(ID.toLowerCase())).toBe("Sam"));
  expect(first.result.current.get(ID.toLowerCase())).toBe("Sam");
  expect(resolve).toHaveBeenCalledTimes(1);
});

it("asks for many ids in calls the service answers in full", async () => {
  resolve.mockImplementation(async ({ ids }: { ids: string[] }) => ids.slice(0, 50).map((id) => ({ id, displayName: `P ${id}` })));
  const texts = Array.from({ length: 60 }, (_, i) => `@<00000000-0000-4000-8000-${String(i).padStart(12, "0")}>`);
  const view = renderHook(() => useMentionIdentityNames("org-many", texts));
  await waitFor(() => expect(view.result.current.size).toBe(60));
  expect(resolve).toHaveBeenCalledTimes(2);
});
