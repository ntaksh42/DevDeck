import assert from 'node:assert/strict';
import test from 'node:test';
import * as huge from '../../scripts/fake-ado/scenarios/huge.mjs';
import { withConnectedDesktop, waitForGridText } from './steps.mjs';

const WATCH_MS = 30_000;

test('desktop: a 600-file review stays responsive while its files are read in the background', { timeout: 240_000 }, async (t) => {
  await withConnectedDesktop(t, async ({ browser, artifacts }) => {
    await browser.setTimeout({ script: 120_000 });
    await browser.$('button[data-nav-label="My Reviews"]').click();
    await browser.keys(['Control', 'e']);
    const grid = await waitForGridText(browser, 'My review pull requests', '超巨大 PR');
    await grid.$('[role="row"]').click();
    await browser.execute((duration) => {
      const seen = { blocked: 0, longest: 0, shown: null, done: false };
      window.watch = seen;
      new PerformanceObserver((list) => {
        for (const task of list.getEntries()) {
          if (seen.done) return;
          seen.blocked += task.duration;
          seen.longest = Math.max(seen.longest, task.duration);
        }
      }).observe({ type: 'longtask' });
      const start = performance.now();
      const look = () => {
        if (document.querySelector('[data-diff-scroll] [data-diff-line]')) seen.shown = performance.now() - start;
        else requestAnimationFrame(look);
      };
      look();
      setTimeout(() => { seen.done = true; }, duration);
    }, WATCH_MS);
    await browser.keys('v');
    await browser.waitUntil(() => browser.execute(() => window.watch.done), { timeout: 120_000, interval: 1000 });
    const { blocked, longest, shown } = await browser.execute(() => window.watch);
    console.log(JSON.stringify({ shown: Math.round(shown), blocked: Math.round(blocked), longest: Math.round(longest), watched: WATCH_MS }));
    await browser.saveScreenshot(artifacts + '/huge.png');
    assert.ok(blocked < WATCH_MS / 5, `The window did not answer for ${Math.round(blocked)} of ${WATCH_MS} ms`);
    await browser.keys('j');
    await browser.waitUntil(() => browser.execute(() => /Mapping006/.test(document.querySelector('[data-diff-file][aria-current="true"]')?.dataset.diffFile ?? '')), { timeoutMsg: 'The next file did not open' });
  }, huge);
});
