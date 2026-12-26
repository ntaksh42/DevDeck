import assert from 'node:assert/strict';
import test from 'node:test';
import { startFakeAdo } from './server.mjs';
import * as scenario from './scenarios/inbox.mjs';

test('review PR pagination ends after the matching PR instead of repeating it', async (t) => {
  const server = await startFakeAdo({ scenario, org: 'pagination-test', port: 0, options: {} });
  t.after(() => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const url = new URL(`http://127.0.0.1:${server.address().port}/pagination-test/p-platform/_apis/git/pullrequests`);
  url.searchParams.set('searchCriteria.reviewerId', scenario.ME.id);
  url.searchParams.set('$top', '200');
  const first = await (await fetch(url)).json();
  assert.deepEqual(first.value.map((pr) => pr.pullRequestId), [101]);
  url.searchParams.set('$skip', String(first.value.length));
  assert.deepEqual(await (await fetch(url)).json(), { count: 0, value: [] });
});

test('new PR threads persist their comment, author and file context for later retrieval', async (t) => {
  const server = await startFakeAdo({ scenario, org: 'comments-test', port: 0, options: {} });
  t.after(() => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/comments-test/p-platform/_apis/git/repositories/r-api/pullrequests/101/threads`;
  const context = { filePath: '/src/retry.ts', rightFileStart: { line: 12, offset: 1 } };
  const response = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 1, threadContext: context, comments: [{ content: 'A persisted review comment', commentType: 1 }] }),
  });
  assert.equal(response.status, 200);
  const created = await response.json();
  assert.equal(created.status, 'active');
  assert.equal(created.comments[0].commentType, 'text');
  assert.equal(created.comments[0].content, 'A persisted review comment');
  assert.equal(created.comments[0].author.id, scenario.ME.id);
  assert.deepEqual(created.threadContext, context);
  const retrieved = await (await fetch(url)).json();
  assert.deepEqual(retrieved.value.find((thread) => thread.id === created.id), created);
  assert.equal(new Set(retrieved.value.map((thread) => thread.id)).size, retrieved.count);
  assert.equal((await fetch(url.replace('/101/', '/999/'), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  })).status, 404);
});

test('the diff scenario serves the files of a review at each update', async (t) => {
  const diff = await import('./scenarios/diff.mjs');
  const server = await startFakeAdo({ scenario: diff, org: 'diff-test', port: 0, options: {}, log: () => {} });
  t.after(() => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const root = `http://127.0.0.1:${server.address().port}`;
  const repository = `${root}/diff-test/p-platform/_apis/git/repositories/r-api`;
  const get = async (path) => (await fetch(`${repository}${path}`)).json();
  const { value: iterations } = await get('/pullRequests/301/iterations');
  assert.equal(iterations.length, 2);
  const { changeEntries } = await get('/pullRequests/301/iterations/2/changes?$compareTo=0');
  const typeOf = (path) => changeEntries.find((entry) => (entry.item.path ?? entry.originalPath) === path)?.changeType;
  assert.equal(typeOf('/src/new-name.ts'), 'edit, rename');
  assert.equal(typeOf('/src/removed.cs'), 'delete');
  const { changeEntries: pushed } = await get('/pullRequests/301/iterations/2/changes?$compareTo=1');
  assert.deepEqual(pushed.map((entry) => entry.item.path), ['/src/service.ts']);
  const item = (path, version) => fetch(`${repository}/items?path=${encodeURIComponent(path)}&versionDescriptor.version=${version}`);
  assert.equal((await (await item('/src/__init__.py', '2'.repeat(40))).json()).content, '');
  assert.equal((await item('/src/added.go', '0'.repeat(40))).status, 404);
  await fetch(`${root}/_fake/next`, { method: 'POST' });
  assert.equal((await get('/pullRequests/301/iterations')).count, 3);
});

test('the inbox-bulk scenario keeps projects apart, records votes and answers what you post', async (t) => {
  const bulk = await import('./scenarios/inbox-bulk.mjs');
  const server = await startFakeAdo({ scenario: bulk, org: 'bulk-test', port: 0, options: {}, log: () => {} });
  t.after(() => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const root = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, method = 'GET', body) => (await fetch(`${root}${path}`, {
    method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })).json();
  const project = (id) => `/bulk-test/${id}/_apis/git`;
  const repository = `${project('p-platform')}/repositories/r-api`;
  const next = () => call('/_fake/next', 'POST');

  assert.equal((await call('/bulk-test/_apis/projects')).count, 3);
  const mobile = await call(`${project('p-mobile')}/pullrequests`);
  assert.ok(mobile.count > 0 && mobile.value.every((pr) => pr.repository.name === 'mobile-app'));

  const threads = `${repository}/pullRequests/1201/threads`;
  const { value: [first] } = await call(threads);
  assert.deepEqual(await call(`${threads}/${first.id}`), first);
  const { filePath, rightFileStart } = first.threadContext;
  const file = await call(`${repository}/items?path=${filePath}&versionDescriptor.version=00001201${'a'.repeat(32)}`);
  assert.match(file.content.split('\n')[rightFileStart.line - 1], /BASE_DELAY_MS/);

  await call(`${repository}/pullRequests/1202/reviewers/${bulk.ME.id}`, 'PUT', { id: bulk.ME.id, vote: 10, isRequired: true });
  const { reviewers } = await call(`${repository}/pullRequests/1202`);
  assert.equal(reviewers.find((reviewer) => reviewer.id === bulk.ME.id).vote, 10);

  const mine = await call(`${threads}/${first.id}/comments`, 'POST', { content: '確認します' });
  await next();
  const answer = (await call(threads)).value[0].comments.at(-1);
  assert.ok(answer.id > mine.id && answer.author.id !== bulk.ME.id);
  assert.equal((await next()).stage, 2);
  assert.equal((await next()).stage, 3);
  assert.equal((await next()).changed, null);
  await call(`${threads}/${first.id}/comments`, 'POST', { content: '対応します' });
  assert.match((await next()).changed, /1 answer/);
  assert.equal((await next()).changed, null);

  // A post after an answer must stay the newest comment, or its item never closes.
  const last = await call(`${threads}/${first.id}/comments`, 'POST', { content: '完了しました' });
  const ids = (await call(threads)).value[0].comments.map((comment) => comment.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(last.id, Math.max(...ids));
});

test('a work item keeps the assignee and fields you set, and leaves your queries when it is no longer yours', async (t) => {
  const bulk = await import('./scenarios/inbox-bulk.mjs');
  const server = await startFakeAdo({ scenario: bulk, org: 'edit-test', port: 0, options: {}, log: () => {} });
  t.after(() => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const root = `http://127.0.0.1:${server.address().port}/edit-test`;
  const send = (path, method = 'GET', body) => fetch(`${root}${path}`, {
    method, ...(body ? { headers: { 'content-type': 'application/json-patch+json' }, body: JSON.stringify(body) } : {}),
  });
  const item = '/p-platform/_apis/wit/workItems/5001';
  const patch = (...operations) => send(item, 'PATCH', operations);
  const read = async () => (await send(item)).json();
  const mine = async () => (await (await send('/_apis/wit/wiql', 'POST', { query: 'WHERE [System.AssignedTo] = @me' })).json()).workItems.map(({ id }) => id);

  const search = async (query) => (await (await send('/_apis/IdentityPicker/Identities', 'POST', { query })).json()).results[0].identities;
  const [suzuki, ...others] = await search('suzu');
  assert.equal(others.length, 0);
  assert.deepEqual([suzuki.displayName, suzuki.mail, suzuki.entityType], ['Suzuki Mei', 'suzuki@fake.example', 'User']);
  assert.equal((await search('Reviewers')).length, 0, 'a group cannot be an assignee');

  assert.ok((await mine()).includes(5001));
  const before = await read();
  const changed = await (await patch(
    { op: 'add', path: '/fields/System.AssignedTo', value: 'Suzuki Mei <suzuki@fake.example>' },
    { op: 'add', path: '/fields/System.State', value: 'Resolved' },
  )).json();
  assert.equal(changed.fields['System.AssignedTo'].uniqueName, 'suzuki@fake.example');
  assert.equal(changed.fields['System.ChangedBy'].id, bulk.ME.id);
  assert.equal(changed.rev, before.rev + 1);
  assert.deepEqual(await read(), changed);
  assert.ok(!(await mine()).includes(5001));
  const { value: [update] } = await (await send(`${item}/updates`)).json();
  assert.equal(update.fields['System.AssignedTo'].oldValue.id, bulk.ME.id);
  assert.equal(update.fields['System.State'].newValue, 'Resolved');

  // A refused request changes nothing, not even its valid part.
  const unknown = await patch(
    { op: 'add', path: '/fields/System.State', value: 'Closed' },
    { op: 'add', path: '/fields/System.AssignedTo', value: 'Nobody <nobody@fake.example>' },
  );
  assert.equal(unknown.status, 400);
  assert.equal((await patch({ op: 'test', path: '/rev', value: before.rev }, { op: 'add', path: '/fields/System.Tags', value: 'x' })).status, 412);
  assert.deepEqual(await read(), changed);

  // Nobody assigned: the queries still work.
  await patch({ op: 'add', path: '/fields/System.AssignedTo', value: '' });
  assert.equal((await read()).fields['System.AssignedTo'], undefined);
  assert.ok(!(await mine()).includes(5001));
});

test('a work item named in a comment is linked on this server', async (t) => {
  const bulk = await import('./scenarios/inbox-bulk.mjs');
  const server = await startFakeAdo({ scenario: bulk, org: 'links-test', port: 0, options: {}, log: () => {} });
  t.after(() => { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const root = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${root}/_fake/next`, { method: 'POST' });
  const { comments } = await (await fetch(`${root}/links-test/Platform/_apis/wit/workItems/5003/comments`)).json();
  // A pull request is also read by its number alone.
  assert.equal((await (await fetch(`${root}/links-test/_apis/git/pullrequests/1202`)).json()).pullRequestId, 1202);
  assert.match(comments[0].renderedText, new RegExp(`href="${root}/links-test/_workitems/edit/5001"[^>]*>#5001<`));
});
