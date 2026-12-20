import { describe, expect, it } from "vitest";
import { listPipelineApprovals, updatePipelineApproval } from "@/lib/azdoCommands";
import { demoPipelineRuns, demoPipelineRunsFiltered } from "./pipelines";

describe("demo pipeline runs", () => {
  it("returns only the requested definition's runs, like the real backend", () => {
    const ci = demoPipelineRunsFiltered({ definitionId: 1 });
    const nightly = demoPipelineRunsFiltered({ definitionId: 2 });

    expect(ci.length).toBeGreaterThan(0);
    expect(nightly.length).toBeGreaterThan(0);
    expect(ci.every((run) => run.definitionId === 1)).toBe(true);
    expect(nightly.every((run) => run.definitionId === 2)).toBe(true);
    expect(ci.length + nightly.length).toBe(demoPipelineRuns().length);
  });

  it("returns every run when no definition is given", () => {
    expect(demoPipelineRunsFiltered()).toEqual(demoPipelineRuns());
  });

  it("points run links at the demo organization (contoso)", () => {
    for (const run of demoPipelineRuns()) {
      expect(run.webUrl.startsWith("https://dev.azure.com/contoso/")).toBe(true);
    }
  });
});

describe("demo pipeline approvals", () => {
  it("removes decided approvals from the same project's pending list", async () => {
    const project = { organizationId: "contoso", projectId: "demo-project" };
    const otherProject = { ...project, projectId: "demo-tools" };
    const before = await listPipelineApprovals(project);
    const otherBefore = await listPipelineApprovals(otherProject);

    for (const [index, status] of (["approved", "rejected"] as const).entries()) {
      const approvalId = before[index].id;
      await expect(updatePipelineApproval({ ...project, approvalId, status })).resolves.toEqual([
        expect.objectContaining({ id: approvalId, status }),
      ]);
      expect(await listPipelineApprovals(project)).toEqual(before.slice(index + 1));
    }
    expect(await listPipelineApprovals(otherProject)).toEqual(otherBefore);
  });
});
