import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { precacheFiles, reloadRequest } from '../js/precache.js';

test('install stores each file from a cache: reload request', async () => {
  const home = 'https://delpheum.github.io/phalanx/js/screens/home.js';
  const seen = [];
  const stored = new Map();
  await precacheFiles({
    async put(url, response) {
      stored.set(url, response.body);
    },
  }, [home], async (request) => {
    seen.push(request);
    return { ok: true, status: 200, body: 'export const home = 1;' };
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].cache, 'reload');
  assert.equal(seen[0].url, home);
  assert.equal(stored.get(home), 'export const home = 1;');
  assert.equal(reloadRequest(home).cache, 'reload');
});

test('the service worker never fills its cache from the browser HTTP cache', () => {
  const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /addAll/);
  assert.equal((source.match(/reloadRequest\(/g) || []).length, 1);
  assert.match(source, /precacheFiles\(/);
  assert.match(source, /fetch\(reloadRequest\(request\.url\)\)/);
  const install = source.slice(source.indexOf("addEventListener('install'"), source.indexOf("addEventListener('activate'"));
  assert.match(install, /precacheFiles\(/);
  assert.doesNotMatch(install, /fetch\(request\)/);
});
