import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const settle = () => new Promise(resolve => setImmediate(resolve));

test('Linked lessons sync after each save and never reach another account or replace another copy', async context => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom',
    plugins: [{ name: 'fake-source', enforce: 'pre', load(id) {
      if (!id.endsWith('/study/shared/storage/source.ts')) return;
      return `export const readSavedLesson = async id => ({ id, title: { vi: 'Tim', en: '' } });
        export const saveImportedLesson = undefined, unpackStudyDocument = undefined;
        export const packStudyDocument = async () => globalThis.packLesson();`;
    } }] });
  const realFetch = globalThis.fetch;
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  let account = 'an', offline = false, title = 'first', onPut;
  const copies = new Map(), trash = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key),
  } });
  globalThis.packLesson = async () => ({ bytes: new TextEncoder().encode(title) });
  globalThis.fetch = async (path, { method, headers, body } = {}) => {
    if (offline) throw new TypeError('Failed to fetch');
    if (path === '/v1/study?cursor=') return Response.json({ next_cursor: '', items: [...copies]
      .filter(([key]) => key.startsWith(account + '/')).map(([key, { etag }]) => ({ id: key.split('/').at(-1), etag })) });
    if (path === '/v1/me') return account ? Response.json({ id: account }) : new Response(null, { status: 401 });
    if (path === '/v1/trash?cursor=') return Response.json({ next_cursor: '', items: [...trash].map(([id, { etag }]) => ({ id, etag, trashed_until: '2030-01-31T00:00:00Z' })) });
    const [, trashed, action] = path.match(/^\/v1\/trash\/(\w+)(\/restore)?$/) ?? [];
    if (trashed) {
      const binned = trash.get(trashed);
      if (!binned || !action && headers['If-Match'] !== binned.etag) return Response.json({ error: 'not_found' }, { status: 404 });
      if (action) copies.set(`${account}/v1/study/${trashed}`, binned);
      trash.delete(trashed);
      return new Response(null, { status: 204 });
    }
    const key = account + path, copy = copies.get(key);
    if (method === 'HEAD') return copy
      ? new Response(null, { headers: { ETag: copy.etag, 'X-Content-SHA256': copy.hash } }) : new Response(null, { status: 404 });
    assert.equal(headers['If-Match'], copy?.etag);
    if (method === 'DELETE') { trash.set(path.split('/').at(-1), copy); copies.delete(key); return new Response(null, { status: 204 }); }
    const etag = `"${(copy ? Number(copy.etag.slice(1, -1)) : 0) + 1}"`;
    copies.set(key, { etag, hash: headers['X-Content-SHA256'], text: new TextDecoder().decode(body) });
    onPut?.();
    return new Response(null, { headers: { ETag: etag } });
  };
  context.mock.method(console, 'error', () => {});
  context.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { cloudState, lessonSaved, listCloudLessons, purgeLesson, removeCloudLesson, restoreLesson, resumeCloudSync, syncLesson, unlinkLesson } = await server.ssrLoadModule('/src/study/shared/storage/cloud.ts');
    const saved = who => copies.get(who + '/v1/study/heart')?.text;
    const reaches = async state => {
      for (let turn = 0; turn < 2000 && cloudState('heart') !== state; turn++) await settle();
      assert.equal(cloudState('heart'), state);
    };
    const edit = text => { title = text; lessonSaved('heart'); };

    edit('local only');
    context.mock.timers.tick(60000);
    await settle();
    assert.equal(cloudState('heart'), 'off');
    assert.equal(copies.size, 0, 'A lesson without permission stays on the device');

    onPut = () => { onPut = undefined; edit('edited while uploading'); };
    await syncLesson('heart');
    context.mock.timers.tick(5000);
    await reaches('synced');
    assert.equal(saved('an'), 'edited while uploading');

    edit('second');
    assert.equal(cloudState('heart'), 'waiting');
    context.mock.timers.tick(5000);
    await reaches('synced');
    assert.equal(saved('an'), 'second');

    const uploaded = copies.get('an/v1/study/heart');
    await syncLesson('heart');
    assert.equal(copies.get('an/v1/study/heart'), uploaded, 'An unchanged lesson is not uploaded again');

    onPut = () => { onPut = undefined; throw new TypeError('The reply got lost'); };
    edit('stored without a reply');
    context.mock.timers.tick(5000);
    await reaches('unavailable');
    assert.equal(saved('an'), 'stored without a reply');
    edit('edited after the lost reply');
    for (let turn = 0; turn < 20; turn++) await settle();
    context.mock.timers.tick(30000);
    await reaches('synced');
    assert.equal(saved('an'), 'edited after the lost reply');

    offline = true;
    edit('written offline');
    context.mock.timers.tick(5000);
    await reaches('unavailable');
    offline = false;
    for (let turn = 0; turn < 20; turn++) await settle();
    context.mock.timers.tick(30000);
    await reaches('synced');
    assert.equal(saved('an'), 'written offline');

    account = 'binh';
    edit('third');
    context.mock.timers.tick(5000);
    await reaches('account');
    assert.equal(saved('binh'), undefined, 'Another account must not receive the lesson');
    account = '';
    edit('fourth');
    context.mock.timers.tick(5000);
    await reaches('unauthorized');

    account = 'an';
    copies.set('an/v1/study/heart', { etag: '"9"', hash: 'other', text: 'other device' });
    resumeCloudSync(['heart']);
    context.mock.timers.tick(1);
    await reaches('conflict');
    edit('fifth');
    context.mock.timers.tick(60000);
    await settle();
    assert.equal(saved('an'), 'other device', 'Another copy is replaced only after the user agrees');
    assert.equal(await syncLesson('heart'), '"9"');
    assert.equal(await syncLesson('heart', '"9"'), undefined);
    assert.equal(cloudState('heart'), 'synced');
    assert.equal(saved('an'), 'fifth');

    copies.delete('an/v1/study/heart');
    await listCloudLessons(['heart']);
    context.mock.timers.tick(1);
    await reaches('removed');
    edit('after the removal');
    context.mock.timers.tick(60000);
    await settle();
    assert.equal(saved('an'), undefined, 'A copy deleted on another device must not come back by itself');
    unlinkLesson('heart');
    await syncLesson('heart');
    assert.equal(saved('an'), 'after the removal');

    copies.set('an/v1/study/heart', { etag: '"12"', hash: 'other', text: 'other device' });
    await assert.rejects(removeCloudLesson('heart'), problem => problem === 'conflict');
    assert.equal(saved('an'), 'other device', 'Newer changes from another device are never deleted unseen');
    await removeCloudLesson('heart', '"12"');
    assert.equal(saved('an'), undefined);
    assert.equal(cloudState('heart'), 'off');

    const listed = async () => {
      const { lessons, trash } = await listCloudLessons(['heart']);
      return [lessons, trash].map(list => list.map(({ id, etag }) => id + etag));
    };
    assert.deepEqual(await listed(), [[], ['heart"12"']]);
    await assert.rejects(purgeLesson('heart', '"11"'), problem => problem === 'unavailable');
    assert.deepEqual(await listed(), [[], ['heart"12"']], 'Only the version the user saw is deleted for good');
    await restoreLesson('heart');
    assert.deepEqual(await listed(), [['heart"12"'], []]);
    await removeCloudLesson('heart', '"12"');
    await purgeLesson('heart', '"12"');
    assert.deepEqual(await listed(), [[], []]);

    title = 'fifth';
    await syncLesson('heart');
    trash.set('heart', copies.get('an/v1/study/heart'));
    copies.delete('an/v1/study/heart');
    await listed();
    context.mock.timers.tick(1);
    await reaches('removed');
    await restoreLesson('heart');
    await listed();
    context.mock.timers.tick(1);
    await reaches('synced');
    unlinkLesson('heart');
    edit('sixth');
    context.mock.timers.tick(60000);
    await settle();
    assert.equal(cloudState('heart'), 'off');
    assert.equal(saved('an'), 'fifth');
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.packLesson;
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
    await server.close();
  }
});
