import { z } from "zod";
import { invokeCommand } from "./runtime";
import type { PrLocatorInput } from "./prReview";

const prPolicySchema = z.object({
  name: z.string(),
  /** approved | rejected | running | queued | broken */
  status: z.string(),
  isBlocking: z.boolean(),
  minimumApproverCount: z.number().nullable(),
  /** The run of a build validation policy. */
  buildId: z.number().nullable(),
  buildDefinitionId: z.number().nullable(),
});
export type PrPolicy = z.infer<typeof prPolicySchema>;

/** Branch policies evaluated for the pull request, unmet ones first. */
export async function listPullRequestPolicies(input: PrLocatorInput): Promise<PrPolicy[]> {
  const result = await invokeCommand("list_pull_request_policies", { input });
  return z.array(prPolicySchema).parse(result);
}
