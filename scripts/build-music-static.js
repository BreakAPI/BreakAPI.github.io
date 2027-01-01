'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const groups=read('aweme/v1/music/collection/index.html');
const songs=read('aweme/v1/music/list/index.html');
const hot=read('aweme/v1/hotsearch/music/billboard/index.html');
const empty=JSON.stringify({status_code:0,has_more:0,cursor:10,music_list:[]},null,2)+'\n';
const files = {
  "aweme/v1/music/category/list/index.html": groups,
  "aweme/v1/music/search/index.html": songs,
  "aweme/v1/music/favorite/list/index.html": empty,
  "rest/v2/music/categories/index.html": groups,
  "rest/v2/music/category/list/index.html": groups,
  "rest/v2/music/collection/index.html": groups,
  "rest/v2/music/collection/list/index.html": groups,
  "rest/v2/music/hot/index.html": hot,
  "rest/v2/music/popular/index.html": hot,
  "rest/v2/music/search/index.html": songs,
  "rest/v2/music/favorite/list/index.html": empty,
  "rest/v2/music/favorites/index.html": empty,
};
for (const [file,body] of Object.entries(files)) {
  const full=path.join(root,file);
  fs.mkdirSync(path.dirname(full),{recursive:true});
  fs.writeFileSync(full,body);
}
