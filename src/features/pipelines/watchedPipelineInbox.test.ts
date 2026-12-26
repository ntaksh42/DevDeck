import { describe, expect, it } from "vitest";
import type { PipelineRunSummary } from "@/lib/azdoCommands";
import { watchedPipelineReport } from "./watchedPipelineInbox";

const NOW = Date.parse("2026-12-26T00:00:00Z");
const sub = { organizationId: "org", projectId: "p", projectName: "Project", definitionId: 1, definitionName: "CI" };

function run(buildId: number, result: string | null, finishTime = "2026-12-25T00:00:00Z") {
  return {
    buildId, result, finishTime, buildNumber: `n${buildId}`, sourceBranch: "refs/heads/main",
    requestedFor: "Avery", webUrl: `https://example.test/${buildId}`,
  } as PipelineRunSummary;
}

describe("watchedPipelineReport", () => {
  it("reports the newest failed run", () => {
    expect(watchedPipelineReport(sub, [run(3, "failed"), run(2, "succeeded")], NOW)).toMatchObject({
      passed: false,
      failedRun: { buildId: 3, summary: "main · #n3", requestedFor: "Avery" },
    });
  });

  it("looks past running and canceled runs", () => {
    const report = watchedPipelineReport(sub, [run(5, null), run(4, "canceled"), run(3, "failed")], NOW);
    expect(report.failedRun?.buildId).toBe(3);
  });

  it("has passed when the newest outcome is a success, partial or not", () => {
    for (const result of ["succeeded", "partiallySucceeded"]) {
      expect(watchedPipelineReport(sub, [run(4, result), run(3, "failed")], NOW)).toMatchObject({ passed: true, failedRun: null });
    }
  });

  it("knows nothing before the runs load, and leaves out an old failure", () => {
    expect(watchedPipelineReport(sub, undefined, NOW)).toMatchObject({ passed: false, failedRun: null });
    const old = run(3, "failed", "2026-11-01T00:00:00Z");
    expect(watchedPipelineReport(sub, [old], NOW)).toMatchObject({ passed: false, failedRun: null });
  });
});
