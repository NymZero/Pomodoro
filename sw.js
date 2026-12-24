// Adapt static MP3s to a seekable phase without a backend. The browser
// loads only the station in use, then serves ranges from the original Blob.
const clips = new Map();
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function load(id) {
  const response = await fetch(new URL(id + '.mp3', self.registration.scope));
  if (!response.ok) throw new Error('Station unavailable');
  const clip = await response.blob();
  if (!clip.size || clip.size % 384) throw new Error('Invalid MP3');
  return clip;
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
