// Runs the repository's Playwright specs against this worktree's own dev server.
//
// The root config reuses whatever already listens on port 1420, which may be
// another worktree's server. This one derives a port from the worktree path and
// never reuses a server, so the tests always see this checkout's code.
//
// Usage: pnpm exec playwright test -c .claude/skills/impl/scripts/e2e.config.ts <spec names>
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import base from "../../../../playwright.config";

const root = fileURLToPath(new URL("../../../..", import.meta.url));
// Playwright loads this file again in every worker, so the port must be stable.
const port = 14300 + (createHash("sha1").update(root).digest().readUInt16BE(0) % 1000);
const url = `http://127.0.0.1:${port}`;

export default {
  ...base,
  testDir: path.join(root, "tests/e2e"),
  outputDir: path.join(root, "test-results"),
  globalSetup: path.join(root, "tests/e2e/global-setup.ts"),
  // Some specs use fixed waits and fail while other apps load the machine, so
  // use few workers and retry as CI does.
  workers: 2,
  retries: 2,
  reporter: [["list"]],
  use: { ...base.use, baseURL: url },
  webServer: {
    command: `pnpm dev --host 127.0.0.1 --port ${port}`,
    cwd: root,
    url,
    reuseExistingServer: false,
    timeout: 120_000,
  },
};
