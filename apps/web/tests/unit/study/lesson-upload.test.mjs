import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';

test('Lesson uploads name the copy they replace and report refusals', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const realFetch = globalThis.fetch;
  const bytes = text => new TextEncoder().encode(text);
  let stored, refusal;
  globalThis.fetch = async (path, { method, headers, body }) => {
    assert.equal(path, '/v1/study/heart');
    if (refusal === 'unauthorized') return new Response(null, { status: 401 });
    const etag = stored && `"${stored.revision}"`;
    if (method === 'HEAD') return stored
      ? new Response(null, { headers: { ETag: etag, 'X-Content-SHA256': stored.hash } })
      : new Response(null, { status: 404 });
    if (refusal) return Response.json({ error: refusal }, { status: 409 });
    assert.equal(headers['If-Match'], etag);
    assert.equal(headers['If-None-Match'], stored ? undefined : '*');
    assert.equal(decodeURIComponent(headers['X-Lesson-Title']), 'Tim ' + 'ạ'.repeat(196));
    assert.match(headers['Idempotency-Key'], /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/);
    assert.equal(headers['X-Content-SHA256'], createHash('sha256').update(body).digest('hex'));
    stored = { revision: (stored?.revision ?? 0) + 1, hash: headers['X-Content-SHA256'] };
    return new Response(null, { headers: { ETag: `"${stored.revision}"` } });
  };
  try {
    const { findCloudCopy, lessonHash, uploadLesson } = await server.ssrLoadModule('/src/study/shared/storage/upload.ts');
    const upload = async (text, replaces) => uploadLesson('heart', bytes(text), await lessonHash(bytes(text)), 'Tim ' + 'ạ'.repeat(300), replaces);
    const copy = async (etag, text) => ({ etag, sha256: await lessonHash(bytes(text)) });
    assert.equal(await findCloudCopy('heart'), undefined);
    assert.equal(await upload('first'), '"1"');
    assert.deepEqual(await findCloudCopy('heart'), await copy('"1"', 'first'));
    assert.equal(await upload('second', '"1"'), '"2"');
    assert.deepEqual(await findCloudCopy('heart'), await copy('"2"', 'second'));
    refusal = 'quota_exceeded';
    await assert.rejects(upload('third', '"2"'), error => error === refusal);
    refusal = 'unauthorized';
    await assert.rejects(findCloudCopy('heart'), error => error === refusal);
  } finally {
    globalThis.fetch = realFetch;
    await server.close();
  }
});
