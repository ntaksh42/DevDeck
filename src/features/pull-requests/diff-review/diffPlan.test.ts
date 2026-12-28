import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { encodePlan, fromPlan, prepareDiff } from "./computeDiff";
import * as matching from "./matchLines";
import { preparedNow, prepareInWorker } from "./prepareDiff";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", () => ({ savePullRequestDiffPlan: save }));

const jobs: Job[] = [];
class Job {
  constructor() { jobs.push(this); }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage: ((event: { data: unknown }) => void) | null = null;
}

beforeEach(() => {
  jobs.length = 0;
  save.mockReset().mockResolvedValue(true);
  vi.stubGlobal("Worker", Job);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const files: [string, string | null, string | null][] = [
  ["edits, moves and repeated lines", "a\n{\n}\nb\n{\n}\nc\nd\n", "x\n{\n}\nc\n{\n}\nB\nd\ne\n"],
  ["reindented code with CRLF", "if (a) {\r\n  run(1);\r\n}\r\n", "if (a) {\n    run(1);\n  run(2);\n}\n"],
  ["a lost newline at the end", "one\ntwo\n", "one\ntwo"],
  ["an added file", null, "one\ntwo\n"],
  ["a removed file", "one\n", null],
];

it.each(files)("rebuilds %s exactly, without matching lines again", (_name, baseContent, targetContent) => {
  for (const mode of [false, true, "all"] as const) {
    const source = { baseContent, targetContent };
    const prepared = prepareDiff(source, mode);
    const cachedPlan = encodePlan(prepared, mode);
    const match = vi.spyOn(matching, "matchLines");
    expect(fromPlan({ ...source, cachedPlan }, mode)).toEqual(prepared);
    expect(match).not.toHaveBeenCalled();
    match.mockRestore();
  }
});

it("ignores a plan of another whitespace mode, another version or no plan at all", () => {
  const source = { baseContent: "a\n", targetContent: " a\n" };
  const cachedPlan = encodePlan(prepareDiff(source, true), true);
  expect(fromPlan({ ...source, cachedPlan }, false)).toBeNull();
  expect(fromPlan({ ...source, cachedPlan: JSON.stringify({ ...JSON.parse(cachedPlan), version: 0 }) }, true)).toBeNull();
  expect(fromPlan({ ...source, cachedPlan: "{" }, true)).toBeNull();
  expect(fromPlan(source, true)).toBeNull();
});

it("saves what a worker computed and opens the file at once the next time", async () => {
  const source = { baseContent: "a\n".repeat(20_000), targetContent: "a\n".repeat(20_001), cacheId: "id" };
  const pending = prepareInWorker(source, false);
  const prepared = prepareDiff(source, false);
  const plan = encodePlan(prepared, false);
  save.mockRejectedValueOnce(new Error("offline")); // Must not reach the reader.
  jobs[0].onmessage!({ data: { ...prepared, plan } });
  expect(await pending).toEqual(prepared);
  expect(save).toHaveBeenCalledExactlyOnceWith("id", plan);
  expect(preparedNow({ ...source, cachedPlan: plan }, false)).toEqual(prepared);
  expect(jobs).toHaveLength(1);
});

it("compares files read in the background off the main thread well below the size limit of the open one", async () => {
  const medium = () => ({ baseContent: "a\n".repeat(3000), targetContent: "b\n".repeat(3000) });
  expect(preparedNow(medium(), false)?.stats).toEqual({ added: 3000, removed: 3000 });
  void prepareInWorker(medium(), false);
  expect(jobs).toHaveLength(1);
  // A file near 60,000 characters took over a second here.
  expect(preparedNow({ baseContent: "a\n".repeat(14_000), targetContent: "b\n".repeat(14_000) }, false)).toBeNull();
  void prepareInWorker({ baseContent: "a", targetContent: "b" }, false);
  expect(jobs).toHaveLength(1);
});

it("keeps the lines on screen when the background read of the same file finishes later", async () => {
  const source = { baseContent: "a\n".repeat(3000), targetContent: "b\n".repeat(3000) };
  const background = prepareInWorker(source, false);
  const shown = preparedNow(source, false);
  jobs[0].onmessage!({ data: prepareDiff(source, false) });
  expect(await background).toBe(shown);
  expect(preparedNow(source, false)).toBe(shown);
});
