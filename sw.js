// Adapt static MP3s to a seekable phase without a backend.
const clips = new Map();
const fmSize = 63000 * 384;
const blockSize = 500 * 384; // 12 seconds of audio.
const blocks = new Map();
let fullMix;
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function load(id) {
  const response = await fetch(new URL(id + '.mp3', self.registration.scope));
  if (!response.ok) throw new Error('Station unavailable');
  const clip = await response.blob();
  if (!clip.size || clip.size % 384) throw new Error('Invalid MP3');
  return clip;
}

// Fetch only the part of the rotation needed now. Safari can probe a file
// with a two-byte request, then ask for the same data in a larger range.
async function fetchBlock(start) {
  if (fullMix) return (await fullMix).subarray(start, start + blockSize);
  const end = Math.min(start + blockSize, fmSize) - 1;
  const response = await fetch(new URL('fm.mp3', self.registration.scope), {
    headers: { Range: 'bytes=' + start + '-' + end }
  });
  // Basic static servers may ignore Range. Keep serving Safari valid 206
  // responses even there, using the full download only in this case.
  if (response.status === 200) {
    if (!fullMix) {
      fullMix = response.arrayBuffer().then(buffer => {
        if (buffer.byteLength !== fmSize) throw new Error('Invalid station size');
        return new Uint8Array(buffer);
      }).catch(error => {
        fullMix = null;
        throw error;
      });
    } else {
      response.body?.cancel();
    }
    return (await fullMix).subarray(start, end + 1);
  }
  if (response.status !== 206 ||
      response.headers.get('Content-Range') !== 'bytes ' + start + '-' + end + '/' + fmSize) {
    await response.body?.cancel();
    throw new Error('Station range unavailable');
  }
  const block = new Uint8Array(await response.arrayBuffer());
  if (block.length !== end - start + 1) throw new Error('Incomplete station range');
  return block;
}

function fmStream(firstFrame, cursor, end) {
  let cancelled = false;
  return new ReadableStream({
    async pull(controller) {
      const offset = (firstFrame * 384 + cursor) % fmSize;
      const start = offset - offset % blockSize;
      if (!blocks.has(start)) {
        blocks.set(start, fetchBlock(start).catch(error => {
          blocks.delete(start);
          throw error;
        }));
      }
      const block = await blocks.get(start);
      if (cancelled) return;
      const from = offset - start;
      const count = Math.min(block.length - from, end + 1 - cursor);
      controller.enqueue(block.slice(from, from + count));
      cursor += count;
      if (cursor > end) controller.close();
    },
    cancel() { cancelled = true; }
  });
}

async function radio(request, id, firstFrame, minutes) {
  // 128 kb/s CBR, 48 kHz, independent 384-byte frames (24 ms).
  const size = Number(minutes) * 60 * 16000;
  const range = request.headers.get('Range');
  const headers = new Headers({'Content-Type':'audio/mpeg', 'Accept-Ranges':'bytes', 'Cache-Control':'no-store'});
  let start = 0, end = size - 1;
  if (range) {
    const bytes = /^bytes=(\d*)-(\d*)$/.exec(range);
    const invalid = () => new Response(null, {status:416, headers:{'Content-Range':'bytes */' + size}});
    if (!bytes || (!bytes[1] && !bytes[2])) return invalid();
    if (!bytes[1]) start = Math.max(0, size - Number(bytes[2]));
    else {
      start = Number(bytes[1]);
      if (bytes[2]) end = Math.min(end, Number(bytes[2]));
    }
    if (start > end) return invalid();
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  }
  headers.set('Content-Length', end - start + 1);
  const init = {headers, status:range ? 206 : 200};
  if (request.method === 'HEAD') return new Response(null, init);
  if (id === 'fm') return new Response(fmStream(firstFrame, start, end), init);
  if (!clips.has(id)) clips.set(id, load(id).catch(error => {
    clips.delete(id);
    throw error;
  }));
  const clip = await clips.get(id);
  const parts = [];
  for (let cursor = start; cursor <= end;) {
    const offset = (firstFrame * 384 + cursor) % clip.size;
    const count = Math.min(clip.size - offset, end + 1 - cursor);
    parts.push(clip.slice(offset, offset + count));
    cursor += count;
  }
  return new Response(new Blob(parts, {type:'audio/mpeg'}), init);
}

self.addEventListener('fetch', event => {
  const {request} = event;
  const scope = self.registration.scope;
  if (!request.url.startsWith(scope) || !['HEAD','GET'].includes(request.method)) return;
  const path = request.url.slice(scope.length);
  const match = /^radio\/(fm|synth|lofi|pioggia)\/(\d{1,12})\/([1-9]\d?)\.mp3$/.exec(path);
  if (match) event.respondWith(radio(request, ...match.slice(1)).catch(() => new Response(null, {status:503})));
});
