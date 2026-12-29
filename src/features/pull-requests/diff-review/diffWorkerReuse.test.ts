import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prepareDiff, prepareInWorker } from "./prepareDiff";

const jobs: Job[] = [];
class Job {
  constructor() { jobs.push(this); }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror?: () => void;
  onmessageerror?: () => void;
  send(data: unknown) { this.onmessage?.({ data }); }
}

const large = () => ({ baseContent: null, targetContent: "a".repeat(60001) });

beforeEach(() => {
  jobs.length = 0;
  vi.stubGlobal("Worker", Job);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reuses one shared worker for background comparisons and recovers from crashes", async () => {
  const first = large();
  const second = large();
  const third = large();
  const fourth = large();
  const p1 = prepareInWorker(first, false, undefined, true);
  const p2 = prepareInWorker(second, false, undefined, true);
  const p3 = prepareInWorker(third, false, undefined, true);
  const p4 = prepareInWorker(fourth, false, undefined, true);
  expect(jobs).toHaveLength(1);
  expect(jobs[0].postMessage).toHaveBeenCalledTimes(1);

  const preparedFirst = prepareDiff(first, false);
  jobs[0].send(preparedFirst);
  expect(await p1).toBe(preparedFirst);
  expect(jobs[0].terminate).not.toHaveBeenCalled();
  expect(jobs[0].postMessage).toHaveBeenCalledTimes(2);

  // A crash falls back inline for the active job and replaces the worker for queued ones.
  jobs[0].onerror!();
  expect((await p2).stats.added).toBe(1);
  expect(jobs[0].terminate).toHaveBeenCalledOnce();
  expect(jobs).toHaveLength(2);
  expect(jobs[1].postMessage).toHaveBeenCalledTimes(1);

  // onmessageerror follows the same recovery path.
  jobs[1].onmessageerror!();
  expect((await p3).stats.added).toBe(1);
  expect(jobs[1].terminate).toHaveBeenCalledOnce();
  expect(jobs).toHaveLength(3);

  const preparedFourth = prepareDiff(fourth, false);
  jobs[2].send(preparedFourth);
  expect(await p4).toBe(preparedFourth);
  expect(jobs[2].terminate).not.toHaveBeenCalled();
});
