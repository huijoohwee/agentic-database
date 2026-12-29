import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const basePackage = dirname(dirname(require.resolve('@agentic-base/views-react')));
const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
  encoding: 'utf8', cwd: import.meta.dirname,
}).trim();
const ownerRoot = resolve(gitDir, '..', '..');
const geo = process.env.AGENTIC_GEO_ROOT ?? join(ownerRoot, 'agentic-geo');
const designRoot = process.env.AGENTIC_DESIGN_SYSTEM_ROOT ?? join(ownerRoot, 'agentic-design-system');
const designRevision = '054c6eeced28a145ff262f05e47af97c0657855d';
const designFile = path => execFileSync('git', ['-C', designRoot, 'show', `${designRevision}:site/${path}`], {
  maxBuffer: 500_000,
});
const geoRevision = '1884123a570afff42ef9cc6de9c13c2c8707f869';
const geoFile = path => execFileSync('git', ['-C', geo, 'show', `${geoRevision}:${path}`], { maxBuffer: 500_000 });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
// Geo's check is one file without imports, so it runs straight from the pinned commit.
const { readDatasetManifest, verifyDatasetFile } = await import(
  'data:text/javascript;base64,' + geoFile('src/dataset-manifest.mjs').toString('base64'));
const { credit, files: [areas] } = readDatasetManifest(JSON.parse(geoFile('data/manifests/sg-planning-areas.json')));
const data = await verifyDatasetFile(areas, geoFile(areas.path));

const baseFile = path => readFileSync(join(basePackage, 'packages/views-react', path));
const staticFile = path => readFileSync(new URL(path, import.meta.url));
const html = 'text/html; charset=utf-8', js = 'text/javascript; charset=utf-8', css = 'text/css; charset=utf-8';
const assets = new Map([
  ['/', [html, staticFile('index.html')]],
  ['/preview.css', [css, staticFile('preview.css')]],
  ['/preview.mjs', [js, staticFile('preview.mjs')]],
  ['/base-table.js', [js, baseFile('dist/browser-data-view.js')]],
  ['/base-table.css', [css, baseFile('src/browser/browserDataView.css')]],
  ['/svg-view.mjs', [js, geoFile('src/svg-view.mjs')]],
  ['/core.mjs', [js, geoFile('src/core.mjs')]],
  ['/areas.json', ['application/json', Buffer.from(JSON.stringify({
    features: JSON.parse(data).features, credit: credit.credit,
    sourceUrl: credit.sourceUrl, licence: credit.licence, licenceUrl: credit.licenceUrl,
  }))]],
]);
const designAssets = {
  js: ['dashboard.mjs', 'map-panel.js', 'toolbar-icons.js', 'annotation-targets.js'],
  css: ['vendor/shared-ui-profile.css', 'vendor/typography.css', 'vendor/base-profile.css',
    'vendor/graph-profile.css', 'map-panel.css', 'floating-panel.css', 'toolbar.css', 'collection-layout.css'],
};
for (const [type, files] of [[js, designAssets.js], [css, designAssets.css], ['application/json', ['icons.json']]]) {
  for (const path of files) assets.set('/design/' + path, [type, designFile(path)]);
}
if ([...assets.values()].some(([, bytes]) => bytes.length >= 500_000)) {
  throw new Error('Preview asset exceeds the 500 KB limit');
}
const revision = hash([...assets.values()].map(([, bytes]) => hash(bytes)).join('')).slice(0, 16);
assets.set('/sw.js', [js, Buffer.from(`
const prefix = 'agentic-database-areas-';
const cacheName = prefix + ${JSON.stringify(revision)};
const urls = new Set(${JSON.stringify([...assets.keys()])});
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...urls])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !urls.has(url.pathname)) return;
  event.respondWith(caches.open(cacheName).then(cache => cache.match(url.pathname))
    .then(saved => saved ?? fetch(event.request)));
});
`)]);

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4293);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid Dev port');

createServer((request, response) => {
  if (request.headers.host !== `${host}:${response.socket.localPort}`) {
    response.writeHead(403).end();
    return;
  }
  const path = new URL(request.url, `http://${host}`).pathname;
  const asset = assets.get(path);
  if (request.method !== 'GET' || !asset) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'Content-Type': asset[0],
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  }).end(asset[1]);
}).listen(port, host, function () {
  console.log(`Planning areas · http://${host}:${this.address().port}/`);
});
