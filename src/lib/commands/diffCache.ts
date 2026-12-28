import { z } from "zod";
import { invokeCommand } from "./runtime";

/** Keeps a finished comparison with the cached file; false when that file is no longer kept. */
export async function savePullRequestDiffPlan(id: string, plan: string): Promise<boolean> {
  return z.boolean().parse(await invokeCommand("save_pull_request_diff_plan", { id, plan }));
}
