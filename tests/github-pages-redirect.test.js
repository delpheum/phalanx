import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LIVE_URL, redirectTarget, retireGithubPagesApp } from '../github-pages/redirect.js';

const indexHtml = readFileSync(new URL('../github-pages/index.html', import.meta.url), 'utf8');
const notFoundHtml = readFileSync(new URL('../github-pages/404.html', import.meta.url), 'utf8');
const stubWorker = readFileSync(new URL('../github-pages/sw.js', import.meta.url), 'utf8');
const appHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('GitHub Pages stub sends old bookmarks to Cloudflare Pages', () => {
  assert.equal(LIVE_URL, 'https://delpheum-phalanx.pages.dev/');
  assert.equal(redirectTarget('https://delpheum.github.io/phalanx/'), LIVE_URL);
  assert.equal(redirectTarget('https://delpheum.github.io/phalanx/#/workout'), 'https://delpheum-phalanx.pages.dev/#/workout');
  assert.equal(redirectTarget('https://delpheum.github.io/phalanx/?safe=1'), 'https://delpheum-phalanx.pages.dev/?safe=1');
  assert.equal(
    redirectTarget('https://delpheum.github.io/phalanx/privacy.html?from=old#top'),
    'https://delpheum-phalanx.pages.dev/privacy.html?from=old#top',
  );
});

test('the stub pages refresh, name the canonical host, and load the retire script', () => {
  for (const html of [indexHtml, notFoundHtml]) {
    assert.match(html, /<meta http-equiv="refresh" content="0; url=https:\/\/delpheum-phalanx\.pages\.dev\/">/);
    assert.match(html, /<link rel="canonical" href="https:\/\/delpheum-phalanx\.pages\.dev\/">/);
    assert.match(html, /window\.location\.replace/);
    assert.match(html, /delpheum\.github\.io/);
    assert.match(html, /serviceWorker/);
    assert.match(html, /unregister/);
    assert.match(html, /href="https:\/\/delpheum-phalanx\.pages\.dev\/"/);
  }
  assert.match(stubWorker, /unregister/);
  assert.match(stubWorker, /caches\.delete/);
  assert.match(stubWorker, /delpheum-phalanx\.pages\.dev/);
});

test('retiring the old host unregisters workers and clears caches before leaving', async () => {
  const unregistered = [];
  const deleted = [];
  let leftFor = '';
  await retireGithubPagesApp({
    location: {
      href: 'https://delpheum.github.io/phalanx/#/settings',
      replace(url) { leftFor = url; },
    },
    navigator: {
      serviceWorker: {
        getRegistrations: async () => [{ unregister: async () => { unregistered.push('sw'); } }],
      },
    },
    caches: {
      keys: async () => ['phalanx-0.3.0', 'phalanx-0.3.1'],
      delete: async (key) => { deleted.push(key); },
    },
  });
  assert.deepEqual(unregistered, ['sw']);
  assert.deepEqual(deleted, ['phalanx-0.3.0', 'phalanx-0.3.1']);
  assert.equal(leftFor, 'https://delpheum-phalanx.pages.dev/#/settings');

  let stayed = '';
  await retireGithubPagesApp({
    location: {
      href: 'https://delpheum-phalanx.pages.dev/github-pages/',
      replace(url) { stayed = url; },
    },
  });
  assert.equal(stayed, '');
});

test('the Cloudflare Pages app shell stays the real Phalanx page', () => {
  assert.match(appHtml, /js\/boot\.js/);
  assert.match(appHtml, /<link rel="canonical" href="https:\/\/delpheum-phalanx\.pages\.dev\/">/);
  assert.doesNotMatch(appHtml, /http-equiv="refresh"/);
  assert.match(workflow, /path: github-pages/);
  assert.match(workflow, /wrangler pages deploy \./);
  assert.doesNotMatch(workflow, /upload-pages-artifact[\s\S]*path: \./);
});
