import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { withConnectedDesktop } from './steps.mjs';

test('desktop: Inbox requests use the entry connection while GitHub is active', { timeout: 120_000 }, async (t) => {
  await withConnectedDesktop(t, async ({ browser, org, artifacts }) => {
    const githubId = `github:${org}`;
    // A credential-free connection in the harness database is enough to select
    // GitHub. All expected service requests still go to the loopback ADO fixture.
    const db = new DatabaseSync(path.join(artifacts, 'data', 'azdodeck.sqlite3'));
    try {
      db.exec('PRAGMA busy_timeout = 3000');
      db.prepare(`
        INSERT INTO organizations
          (id, name, base_url, auth_provider, credential_key, created_at, updated_at, provider_kind)
        VALUES (?, ?, 'https://example.test', 'github_pat', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'github')
      `).run(githubId, githubId, `test:credential-free:${org}`);
    } finally {
      db.close();
    }

    try {
      const result = await browser.execute(async (github, azure) => {
        const invoke = window.__TAURI_INTERNALS__.invoke;
        await invoke('set_active_organization', { id: github });
        const capabilities = await invoke('get_provider_capabilities');
        const pullRequest = { organizationId: azure, projectId: 'p-platform', repositoryId: 'r-api', pullRequestId: 101 };
        const workItem = { organizationId: azure, projectId: 'p-platform', workItemId: 201 };
        const results = await Promise.allSettled([
          invoke('get_pull_request_review', { input: pullRequest }),
          invoke('get_work_item_preview', { input: workItem }),
          invoke('post_pull_request_comment', {
            input: { ...pullRequest, content: 'Scoped desktop fixture comment' },
          }),
        ]);
        return { provider: capabilities.kind, results };
      }, githubId, org);
      assert.equal(result.provider, 'github');
      assert.deepEqual(result.results.map(({ status, reason }) => ({
        status, ...(reason ? { reason } : {}),
      })), [{ status: 'fulfilled' }, { status: 'fulfilled' }, { status: 'fulfilled' }]);
      assert.match(result.results[0].value.title, /Retry policy for the gateway client/);
      assert.match(result.results[1].value.title, /Gateway timeout investigation/);
      assert.ok(result.results[2].value.comments.some((comment) => comment.content === 'Scoped desktop fixture comment'));
    } finally {
      await browser.execute((id) =>
        window.__TAURI_INTERNALS__.invoke('delete_organization', { id }), githubId);
    }
  });
});
