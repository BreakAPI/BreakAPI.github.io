'use strict';
// Static snapshots for GitHub Pages; dynamic features require the Vercel API.
const fs = require('node:fs');
const path = require('node:path');
const { handleMusic, fallbackOrigin } = require('../lib/music');
const root = path.join(__dirname, '..');
const routes = [
  'aweme/v1/music/category/list',
  'aweme/v1/music/search', 'aweme/v1/music/favorite/list',
  'rest/v2/music/categories', 'rest/v2/music/category/list',
  'rest/v2/music/collection', 'rest/v2/music/collection/list',
  'rest/v2/music/hot', 'rest/v2/music/popular', 'rest/v2/music/search',
  'rest/v2/music/favorite/list', 'rest/v2/music/favorites'
];
for (const route of routes) {
  const file = path.join(root, route, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const result = handleMusic({ headers: {} }, '/' + route, new URLSearchParams(), {}, fallbackOrigin);
  delete result.extra;
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
}
// The five primary static endpoints are maintained separately for Musical.ly 7.5.0.
// Do not overwrite them with the expanded dynamic API payload.
