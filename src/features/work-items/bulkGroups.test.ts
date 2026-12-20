import { expect, it, vi } from "vitest";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import { runBulkGroups } from "./useBulkActions";

it("retains successes before a transport failure and distinguishes unattempted groups", async () => {
  const items = ["a", "b", "c"].map(organizationId =>
    ({ organizationId, projectId: "p", id: 1 }) as WorkItemSummary);
  const send = vi.fn().mockResolvedValueOnce([{ id: 1, error: null }]).mockRejectedValueOnce(new Error("offline"));
  const result = await runBulkGroups(items, send);
  expect(send).toHaveBeenCalledTimes(2);
  expect([...result.succeededOrgIds]).toEqual(["a"]);
  expect(result.succeededKeys.size).toBe(1);
  expect(result.results[1].error).toContain("unknown");
  expect(result.results[2].error).toContain("Not attempted");
});
