import { afterEach, expect, it, vi } from "vitest";
import * as commands from "@/lib/azdoCommands";
import { createPrMentionSearch } from "./prMentionSearch";

afterEach(() => vi.restoreAllMocks());

it("asks for the frequent mentions again after a failed attempt, and only then", async () => {
  const ada = { id: "u1", displayName: "Ada Lovelace", uniqueName: "ada@contoso.com" };
  const load = vi.spyOn(commands, "searchPullRequestMentions")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([ada]);
  const { instant } = createPrMentionSearch("contoso");
  expect(await instant!("ad")).toEqual([]);
  expect(await instant!("ad")).toEqual([ada]);
  expect(await instant!("ada")).toEqual([ada]);
  expect(load).toHaveBeenCalledTimes(2);
});
