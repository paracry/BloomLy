// Background builder (Web Worker). Builds bouquets off the main thread and sends them back piece
// by piece, so the page can start showing the bundle and the first flowers while the rest is built.
'use strict';

importScripts(
  '../config.js',
  '../core/math.js',
  '../data/palettes.js',
  '../../flowers/manifest.js',
  './colors.js',
  './points.js',
  './kit.js',
  './bouquet.js'
);

const loadedFiles = new Set();

// Small cache of recent bouquets: going back to a flower you just looked at skips the rebuild.
// Kept tiny so phones don't run short of memory: 2 bouquets normally, only 1 above 800k points.
const cacheMax = (density) => (density > 800000 ? 1 : 2);
const cache = [];   // { key, msgs }

function send(msg) { self.postMessage(msg, pieceTransfer(msg)); }

self.onmessage = (e) => {
  const { req, flowerId, files, density, mix } = e.data;
  const key = flowerId + '|' + density + '|' + (mix || []).join(',');
  try {
    const hit = cache.findIndex((c) => c.key === key);
    if (hit >= 0) {
      const c = cache.splice(hit, 1)[0];
      cache.unshift(c);
      for (const m of c.msgs) { const copy = structuredClone(m); copy.req = req; send(copy); }
      return;
    }
    for (const f of files) {
      if (!loadedFiles.has(f)) { importScripts(f); loadedFiles.add(f); }
    }
    const rec = [];
    const canCache = typeof structuredClone === 'function';
    streamBouquet(req, flowerId, density, (msg) => {
      if (canCache) rec.push(structuredClone(msg));
      send(msg);
    }, mix);
    if (canCache) {
      cache.unshift({ key, msgs: rec });
      const max = cacheMax(density);
      if (cache.length > max) cache.length = max;
    }
  } catch (err) {
    self.postMessage({ type: 'error', req, error: String((err && err.stack) || err) });
  }
};
