'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
// Primary music responses match the models extracted from the provided 7.5.0 APK.
const aliases = {
  "aweme/v1/music/category/list/index.html": "aweme/v1/music/collection/index.html",
  "rest/v2/music/categories/index.html": "aweme/v1/music/collection/index.html",
  "rest/v2/music/category/list/index.html": "aweme/v1/music/collection/index.html",
  "rest/v2/music/collection/index.html": "aweme/v1/music/collection/index.html",
  "rest/v2/music/collection/list/index.html": "aweme/v1/music/collection/index.html",
  "rest/v2/music/hot/index.html": "aweme/v1/hot/music/index.html",
  "rest/v2/music/popular/index.html": "aweme/v1/hot/music/index.html"
};
for (const [dest, source] of Object.entries(aliases)) {
  const full = path.join(root, dest);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.copyFileSync(path.join(root, source), full);
}
