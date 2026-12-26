#!/usr/bin/env node
// Removes linked worktrees whose work is already merged into main.
//
// Usage: node cleanup-worktrees.mjs [--dry-run]
// A worktree is removed only when its branch has a PR merged into main that
// contains the worktree's HEAD, and it has no uncommitted or untracked files.
// Ignored files (node_modules, target, review/) are deleted with it.
// A worktree that a process is using is kept: git forgets a worktree even when
// deleting its directory fails halfway, so a rerun could not finish the job.
// Run it from the main checkout; the worktree holding the cwd is always kept.
// Exit codes: 0 done, 1 a check or removal failed, 2 usage or git error.
import { execFileSync } from "node:child_process";
import { existsSync, renameSync } from "node:fs";
import { resolve, sep } from "node:path";

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--dry-run")) {
  console.error("Usage: node cleanup-worktrees.mjs [--dry-run]");
  process.exit(2);
}
const dryRun = args.includes("--dry-run");

const run = (command, commandArgs) =>
  execFileSync(command, commandArgs, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const git = (...commandArgs) => run("git", commandArgs);
const errorText = (error) => String(error.stderr || error.message).trim();

function listWorktrees() {
  return git("worktree", "list", "--porcelain")
    .trim()
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const fields = new Map(
        block.split(/\r?\n/).map((line) => {
          const [key, ...rest] = line.split(" ");
          return [key, rest.join(" ")];
        }),
      );
      return {
        path: resolve(fields.get("worktree")),
        head: fields.get("HEAD"),
        branch: fields.get("branch")?.replace("refs/heads/", ""),
        locked: fields.has("locked"),
      };
    });
}

function contains(commit, head) {
  try {
    git("merge-base", "--is-ancestor", head, commit);
    return true;
  } catch {
    return false;
  }
}

// Windows refuses to rename a directory while a process has a file open in it
// or uses it as its working directory.
function inUse(path) {
  const probe = `${path}.cleanup-probe`;
  try {
    renameSync(path, probe);
  } catch {
    return true;
  }
  renameSync(probe, path);
  return false;
}

// Returns why the worktree must stay, or null when it is safe to remove.
function reasonToKeep({ path, head, branch, locked }) {
  const cwd = process.cwd().toLowerCase() + sep;
  if (cwd.startsWith(path.toLowerCase() + sep)) return "current directory";
  if (locked) return "locked";
  if (!existsSync(path)) return "directory is missing";
  if (!branch) return "detached HEAD";
  if (git("-C", path, "status", "--porcelain", "--untracked-files=normal").trim()) return "uncommitted changes";
  const prs = JSON.parse(run("gh", ["pr", "list", "--head", branch, "--base", "main",
    "--state", "merged", "--json", "headRefOid"]));
  if (prs.length === 0) return "no merged PR";
  if (!prs.some((pr) => pr.headRefOid === head || contains(pr.headRefOid, head))) {
    return "has commits outside the merged PR";
  }
  // Last, because it touches the directory.
  if (inUse(path)) return "in use by a process";
  return null;
}

let linked;
try {
  git("fetch", "--quiet", "origin");
  // Forget worktrees whose directory was already deleted by hand.
  if (!dryRun) git("worktree", "prune");
  // The first entry is the main checkout.
  linked = listWorktrees().slice(1);
} catch (error) {
  console.error(errorText(error));
  process.exit(2);
}

let failed = false;
for (const worktree of linked) {
  const label = `${worktree.path} [${worktree.branch ?? "detached"}]`;
  try {
    const reason = reasonToKeep(worktree);
    if (reason) {
      console.log(`kept    ${label}: ${reason}`);
    } else if (dryRun) {
      console.log(`would remove ${label}`);
    } else {
      // Without --force, git refuses if the worktree became dirty meanwhile.
      git("-c", "core.longpaths=true", "worktree", "remove", worktree.path);
      console.log(`removed ${label}`);
    }
  } catch (error) {
    failed = true;
    console.log(`failed  ${label}: ${errorText(error)}`);
  }
}
process.exit(failed ? 1 : 0);
