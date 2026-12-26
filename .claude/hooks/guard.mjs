// Claude Code hook for Edit and Write. Before: refuses edits to tracked files on
// main. After: reports lint and line-limit violations of the edited file.
// Exit code 2 shows stderr to the agent; anything else lets the edit through.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path;
if (!file) process.exit(0);

let dir = path.dirname(file);
while (!existsSync(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir);
const git = (...args) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
const top = git("rev-parse", "--show-toplevel");
// Outside this repository (memory files, scratch sheets) or ignored: not ours.
if (top.status !== 0) process.exit(0);
const root = path.resolve(top.stdout.trim());
// Only this repository and its worktrees, which share one git directory.
const commonDir = (cwd) =>
  path.resolve(
    cwd,
    spawnSync("git", ["-C", cwd, "rev-parse", "--git-common-dir"], { encoding: "utf8" }).stdout.trim(),
  );
if (commonDir(dir) !== commonDir(import.meta.dirname)) process.exit(0);
if (git("check-ignore", "-q", path.resolve(file)).status === 0) process.exit(0);

function block(message) {
  console.error(message);
  process.exit(2);
}

if (input.hook_event_name === "PreToolUse") {
  if (git("branch", "--show-current").stdout.trim() === "main") {
    block("Do not edit on main. Create a worktree (AGENTS.md, Working Safely) and edit there.");
  }
  process.exit(0);
}

const relative = path.relative(root, path.resolve(file)).replaceAll("\\", "/");
const problems = [];
const run = (args) => spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
const lines = run([path.join("scripts", "check-file-lines.mjs"), relative]);
if (lines.status !== 0) problems.push(lines.stderr.trim());
const eslint = path.join(root, "node_modules", "eslint", "bin", "eslint.js");
if (/^src\/.*\.tsx?$/.test(relative) && existsSync(eslint)) {
  const lint = run([eslint, "--no-warn-ignored", relative]);
  // 2 covers stale suppressions and config errors, which CI also fails on.
  if (lint.status !== 0) problems.push(`${lint.stdout}${lint.stderr}`.trim());
}
if (problems.length > 0) block(problems.join("\n"));
