import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const fm = readFileSync(new URL('../fm.mp3', import.meta.url));
const scope = 'https://example.test/Pomodoro/';

function worker(allowRanges = true) {
  let handle, failOnce = false;
  const requests = [];
  runInNewContext(script, {
    Headers, Response, URL, ReadableStream,
    self: {
      registration: { scope },
      addEventListener(type, fn) { if (type === 'fetch') handle = fn; }
    },
    async fetch(url, { headers }) {
      assert.equal(url.href, scope + 'fm.mp3');
      const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range).map(Number);
      requests.push([start, end]);
      if (!allowRanges) return new Response(fm);
      if (failOnce) {
        failOnce = false;
        return new Response(null, { status: 503 });
      }
      return new Response(fm.subarray(start, end + 1), {
        status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${fm.length}` }
      });
    }
  });
  return {
    requests,
    interrupt() { failOnce = true; },
    request(frame, range, method = 'GET') {
      const request = new Request(scope + 'radio/fm/' + frame + '/25.mp3', {
        headers: range ? { Range: range } : {}, method
      });
      let result;
      handle({ request, respondWith(promise) { result = promise; } });
      return result;
    }
  };
}

test('cold Safari probe and playback share a single small request', async () => {
  const { requests, request } = worker();
  const [probe, play] = await Promise.all([request(500, 'bytes=0-1'), request(500, 'bytes=0-4095')]);
  assert.equal(probe.status, 206);
  assert.equal(probe.headers.get('Content-Range'), 'bytes 0-1/24000000');
  assert.deepEqual(Buffer.from(await probe.arrayBuffer()), fm.subarray(192000, 192002));
  assert.deepEqual(Buffer.from(await play.arrayBuffer()), fm.subarray(192000, 196096));
  assert.deepEqual(requests, [[192000, 383999]]);
});

test('a phase can start near the end of the rotation and wrap without a gap', async () => {
  const { request } = worker();
  const response = await request(62999, 'bytes=381-391');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),
    Buffer.concat([fm.subarray(-3), fm.subarray(0, 8)]));
  const tail = await request(0, 'bytes=-20');
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), fm.subarray(23999980, 24000000));
});

test('metadata and invalid ranges need no download, failures allow a retry', async () => {
  const { request, requests, interrupt } = worker();
  assert.equal((await request(0, null, 'HEAD')).headers.get('Content-Length'), '24000000');
  assert.equal((await request(0, 'bytes=24000000-')).status, 416);
  assert.equal(requests.length, 0);
  interrupt();
  await assert.rejects((await request(0, 'bytes=0-1')).arrayBuffer());
  const stream = (await request(0)).body.getReader();
  assert.deepEqual(Buffer.from((await stream.read()).value), fm.subarray(0, 192000));
  await stream.cancel();
  assert.ok(requests.length <= 3);
});

test('servers without range support still provide a seekable FM timeline', async () => {
  const { request, requests } = worker(false);
  for (const frame of [52000, 0]) {
    const response = await request(frame, 'bytes=0-511');
    assert.equal(response.status, 206);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), fm.subarray(frame * 384, frame * 384 + 512));
  }
  assert.equal(requests.length, 1);
});
