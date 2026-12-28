import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import * as diff from '../../scripts/fake-ado/scenarios/diff.mjs';
import { withConnectedDesktop, waitForGridText } from './steps.mjs';

const FILES = 40;
const files = Array.from({ length: FILES }, (_, index) => ({
  changeTrackingId: index + 1, changeType: 'edit',
  item: { path: '/src/file' + String(index).padStart(3, '0') + '.ts' },
}));
let state;
let reads = 0;
const scenario = {
  ...diff,
  createState: (options) => (state = diff.createState(options)),
  git: {
    ...diff.git,
    changes: () => files,
    content(filePath, commit) {
      reads += 1;
      // Few distinct lines in another order: slow to compare. The first file is the largest.
      const step = commit === '0'.repeat(40) ? 7 : 11;
      const count = filePath === files[0].item.path ? 9000 : 2200;
      return ['FIRST_LINE', ...Array.from({ length: count }, (_, i) => 'line' + ((i * i * step) % 41) + ' value'), filePath + step].join('\n');
    },
  },
};

test('desktop: a review opened again after a restart comes from disk until its PR is closed', { timeout: 180_000 }, async (t) => {
  reads = 0;
  await withConnectedDesktop(t, async ({ browser: first, artifacts, restart }) => {
    const data = path.join(artifacts, 'data');
    const databaseFile = () => path.join(data, readdirSync(data).find((name) => name.endsWith('.sqlite3')));
    const cached = () => {
      const db = new DatabaseSync(databaseFile(), { readOnly: true });
      try { return db.prepare('SELECT count(*) AS files, count(plan) AS plans FROM pr_diff_cache').get(); }
      finally { db.close(); }
    };
    const open = async (browser) => {
      await browser.$('button[data-nav-label="My Reviews"]').waitForEnabled();
      await browser.$('button[data-nav-label="My Reviews"]').click();
      await browser.keys(['Control', 'e']);
      const grid = await waitForGridText(browser, 'My review pull requests', 'Diff の確認用');
      await grid.$('[role="row"]').click();
      await browser.execute(() => {
        window.blocked = 0;
        new PerformanceObserver((list) => {
          for (const task of list.getEntries()) window.blocked += task.duration;
        }).observe({ type: 'longtask' });
        // Timed in the page: the driver's own polling is too coarse.
        window.shown = null;
        const start = performance.now();
        const look = () => {
          if (document.querySelector('[data-diff-scroll] [data-diff-line]')) window.shown = performance.now() - start;
          else requestAnimationFrame(look);
        };
        look();
      });
      await browser.keys('v');
      await browser.waitUntil(() => browser.execute(() => window.shown !== null), { timeout: 60_000, timeoutMsg: 'The diff was not shown' });
      return Math.round(await browser.execute(() => window.shown));
    };

    const cold = await open(first);
    // Every file is read and compared in the background; both results are kept.
    await first.waitUntil(() => cached().plans === FILES, { timeout: 90_000, interval: 500, timeoutMsg: 'Not every comparison was saved' });
    const coldReads = reads;
    const coldBlocked = Math.round(await first.execute(() => window.blocked));
    // The commented file is read at the comment's version too.
    assert.ok(coldReads >= FILES * 2);
    for (const name of readdirSync(data).filter((file) => file.includes('.sqlite3'))) {
      assert.ok(!readFileSync(path.join(data, name)).includes('FIRST_LINE'), name + ' holds readable source');
    }

    const second = await restart();
    const warm = await open(second);
    await second.keys(['Control', 'End']);
    // Leave time for the background read to go through the other files.
    await second.pause(5000);
    const warmBlocked = Math.round(await second.execute(() => window.blocked));
    await second.saveScreenshot(artifacts + '/warm.png');
    console.log(JSON.stringify({ cold, warm, coldReads, warmReads: reads - coldReads, coldBlocked, warmBlocked }));
    assert.equal(reads, coldReads, 'Files were requested again');
    assert.ok(warm < cold / 2, `Opened in ${warm} ms from disk, ${cold} ms the first time`);

    state.prs[0].status = 'completed';
    await second.execute(() => window.__TAURI_INTERNALS__.invoke('trigger_sync', { input: {} }));
    await second.waitUntil(() => cached().files === 0, { timeout: 60_000, interval: 500, timeoutMsg: 'The merged PR is still on disk' });
  }, scenario);
});
