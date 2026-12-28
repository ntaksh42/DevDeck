import assert from 'node:assert/strict';
import test from 'node:test';
import * as diff from '../../scripts/fake-ado/scenarios/diff.mjs';
import { withConnectedDesktop, waitForGridText } from './steps.mjs';

// Exercise the desktop REST and IPC paths, including the background scan of
// the first 150 files. Each dense block fits the 40,000-pair cutoff exactly.
const files = Array.from({ length: 320 }, (_, index) => ({
  changeTrackingId: index + 1, changeType: 'edit',
  item: { path: '/src/file' + String(index).padStart(3, '0') + '.ts' },
}));
const scenario = {
  ...diff,
  git: {
    ...diff.git,
    changes: () => files,
    content(path, commit) {
      const word = commit === '0'.repeat(40) ? 'before' : 'after';
      if (path === files[0].item.path) {
        const values = ' const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; '.repeat(28);
        return Array.from({ length: 2010 }, (_, i) => (i % 201 === 200 ? 'same' : word) + i + values).join('\n');
      }
      if (path === files[1].item.path) {
        return Array.from({ length: 30000 }, (_, i) => (i ? 'line' : word) + i + ' 日本語の説明').join('\n');
      }
      return word + ' ' + path;
    },
  },
};

test('desktop: open, navigate and comment on a large review without blocking WebView2', { timeout: 150_000 }, async (t) => {
  await withConnectedDesktop(t, async ({ browser, artifacts }) => {
    await browser.$('button[data-nav-label="My Reviews"]').click();
    await browser.keys(['Control', 'e']);
    const grid = await waitForGridText(browser, 'My review pull requests', 'Diff の確認用');
    const pane = '[data-diff-scroll]';
    const cursor = '[data-diff-cursor="true"]';
    const onLine = async (expected) => browser.waitUntil(() => browser.execute((selector, text) => {
      const el = document.querySelector(selector);
      const view = el?.closest('[data-diff-scroll]')?.getBoundingClientRect();
      if (!view) return false;
      const row = el.getBoundingClientRect();
      return row.bottom > view.top && row.top < view.bottom && el.textContent.includes(text);
    }, cursor, expected), { timeout: 20000, interval: 100, timeoutMsg: 'No visible cursor on ' + expected });

    await grid.$('[role="row"]').click();
    await browser.execute(() => {
      window.longestTask = 0;
      window.taskObserver = new PerformanceObserver(list => {
        for (const task of list.getEntries()) window.longestTask = Math.max(window.longestTask, task.duration);
      });
      window.taskObserver.observe({ type: 'longtask' });
    });
    const start = Date.now();
    await browser.keys('v');
    await onLine('0 const');
    await browser.keys('ArrowDown');
    await onLine('1 const');
    console.log('Open to first cursor move (ms)', Date.now() - start);
    assert.ok(await browser.execute(() => document.querySelectorAll('[data-diff-file]').length < 150));
    await browser.keys('PageDown');
    await browser.waitUntil(() => browser.execute((s) => document.querySelector(s).scrollTop > 0, pane));
    await browser.keys(['Control', 'End']);
    await onLine('same2009');
    await browser.keys('j');
    await onLine('0 日本語');
    await browser.keys(['Control', 'End']);
    await onLine('line29999');
    await browser.keys('d');
    await onLine('line29999');
    await browser.keys(['Control', 'Home']);
    await onLine('0 日本語');
    await browser.keys('c');
    const editor = browser.$('[data-diff-composer] textarea');
    await editor.waitForDisplayed();
    await editor.setValue('Draft for the large diff');
    assert.equal(await editor.getValue(), 'Draft for the large diff');
    await browser.saveScreenshot(artifacts + '/large-diff-draft.png');
    await browser.keys(['Control', 'a']);
    await browser.keys('Backspace');
    assert.equal(await editor.getValue(), '');
    await browser.keys('Escape');
    await editor.waitForExist({ reverse: true });
    await browser.keys('k');
    await onLine('same2009');
    await browser.saveScreenshot(artifacts + '/returned.png');
    await browser.keys('Escape');
    await browser.keys('Escape');
    await browser.$(pane).waitForExist({ reverse: true });
    await grid.waitForDisplayed();
    const longest = await browser.execute(() => {
      window.taskObserver.disconnect();
      return window.longestTask;
    });
    console.log('Longest WebView2 task (ms)', longest);
    assert.ok(longest < 4000, 'WebView2 blocked for ' + longest + ' ms');
  }, scenario);
});
