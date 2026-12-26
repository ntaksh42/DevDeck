#!/usr/bin/env node
// Waits until a pull request is merged, or until something needs attention.
//
// Usage: node wait-ci.mjs <PR number> [--head <sha>] [--timeout <minutes, default 20>]
// --head: ignore results until GitHub shows this commit as the PR head.
// Exit codes: 0 merged (or CI passed without auto-merge), 1 CI failed,
//             2 usage or gh error, 3 merge conflict, 4 timeout,
//             5 closed, or merged without the --head commit.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

function usage() {
  console.error("Usage: node wait-ci.mjs <PR number> [--head <full sha>] [--timeout <minutes>]");
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { head: { type: "string" }, timeout: { type: "string", default: "20" } },
  });
} catch {
  usage();
}
const [number] = parsed.positionals;
const { head, timeout: minutes } = parsed.values;
if (!/^\d+$/.test(number ?? "") || !(Number(minutes) > 0)) usage();
if (head !== undefined && !/^[0-9a-f]{40}$/.test(head)) usage();

const gh = (...args) => JSON.parse(execFileSync("gh", args, { encoding: "utf8" }));

function finish(code, message) {
  console.log(message);
  process.exit(code);
}

// GitHub updates a PR a little after a push or a rerun, so a bad result only
// counts when two polls in a row report it.
let suspect = "";
function confirm(code, key, message) {
  if (suspect === key) finish(code, message);
  suspect = key;
  return `checking again: ${message.split("\n")[0]}`;
}

function check() {
  const pr = gh("pr", "view", number, "--json", "state,mergeable,headRefOid,autoMergeRequest,url");
  if (pr.state === "MERGED" && head && pr.headRefOid !== head) {
    finish(5, `merged without ${head.slice(0, 8)}: ${pr.url}`);
  }
  if (pr.state === "MERGED") finish(0, `merged: ${pr.url}`);
  if (pr.state === "CLOSED") finish(5, `closed without merging: ${pr.url}`);
  if (head && pr.headRefOid !== head) return `waiting for GitHub to show ${head.slice(0, 8)}`;
  if (pr.mergeable === "CONFLICTING") {
    return confirm(3, "conflict", `conflicts with the base branch: ${pr.url}`);
  }

  // Only the newest run for the current head counts; a push cancels older runs.
  const [run] = gh("run", "list", "--workflow", "ci.yml", "--event", "pull_request",
    "--commit", pr.headRefOid, "--limit", "1", "--json", "databaseId,status,conclusion,url");
  if (!run) return "CI has not started";
  if (run.status !== "completed") {
    suspect = "";
    return `CI ${run.status}`;
  }
  if (run.conclusion !== "success") {
    const { jobs } = gh("run", "view", String(run.databaseId), "--json", "jobs");
    const failed = jobs.filter((job) => !["success", "skipped"].includes(job.conclusion));
    return confirm(1, `run ${run.databaseId}`, [`CI ${run.conclusion}: run ${run.databaseId} ${run.url}`,
      ...failed.map((job) => `- ${job.name}: ${job.conclusion}`)].join("\n"));
  }
  if (!pr.autoMergeRequest) finish(0, `CI passed, auto-merge is off: ${pr.url}`);
  return "CI passed, waiting for the merge";
}

const deadline = Date.now() + Number(minutes) * 60_000;
let last = "";
let errors = 0;
for (;;) {
  let status;
  try {
    status = check();
    errors = 0;
  } catch (error) {
    // One failed request must not end a long wait; repeated ones are real.
    errors += 1;
    status = `gh failed: ${String(error.stderr || error.message).trim()}`;
    if (errors >= 3) finish(2, status);
  }
  if (status !== last) console.log(status);
  last = status;
  if (Date.now() > deadline) finish(4, `timed out after ${minutes} minutes: ${status}`);
  await new Promise((done) => setTimeout(done, 15_000));
}
