import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('privacy policies precede all resource loads and allow local audio', () => {
  const head = html.split(/<(?:link|script)\b/i, 1)[0];
  assert.match(head, /<meta name="referrer" content="no-referrer">/);
  const policy = head.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(policy);
  const directives = Object.fromEntries(policy.split(';').map(rule => {
    const [key, ...sources] = rule.trim().split(/\s+/);
    return [key, sources];
  }));
  assert.deepEqual(directives['default-src'], ["'self'"]);
  assert.deepEqual(directives['media-src'], ["'self'", 'blob:']);
  for (const key of ['object-src', 'base-uri', 'form-action', 'frame-src']) {
    assert.deepEqual(directives[key], ["'none'"]);
  }
  for (const key of ['script-src', 'script-src-elem', 'connect-src', 'worker-src']) {
    assert.deepEqual(directives[key] ?? directives['default-src'], ["'self'"]);
  }
});
