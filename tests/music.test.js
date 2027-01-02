'use strict';
const assert = require('node:assert/strict');
const handler = require('../api/index');
const fs = require('node:fs');
const path = require('node:path');

async function call(url, body, method = 'GET') {
  const req = { url, body: body || {}, method, headers: {host:'breakapi.example.test'} };
  const res = {
    headers: {}, setHeader(k,v){this.headers[k]=v;}, status(n){this.statusCode=n;return this;},
    json(value){this.value=value;return this;}, end(){return this;}
  };
  await handler(req,res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8');
  return res.value;
}
(async () => {
  const all = await call('/rest/v2/music/list');
  assert.equal(all.music_list.length,13);
  assert.equal(all.mc_list.length,8);
  assert.ok(all.music_list.filter(m => m.is_demo).every(m => m.play_url.url_list[0] === 'https://breakapi.example.test/piosenka1.mp3'));
  assert.ok(all.music_list.filter(m => m.is_demo).every(m => m.duration === 8));
  assert.equal(all.music_list.filter(m => !m.is_demo).length,5);
  for (const m of all.music_list) assert.ok(fs.existsSync(path.join(__dirname,'..',new URL(m.cover_url).pathname)));
  const pop = await call('/aweme/v1/music/list?mc_id=1');
  assert.deepEqual(pop.music_list.map(m=>m.id_str),['10002','10003','10004','10005','10006','10001']);
  const rap = await call('/rest/v2/music/list?categoryId=2');
  assert.deepEqual(rap.music_list.map(m=>m.id_str),['20002']);
  const paged = await call('/aweme/v1/music/list?count=2&cursor=1');
  assert.equal(paged.music_list.length,2);
  assert.equal(paged.cursor,3);
  assert.equal(paged.has_more,1);
  const search = await call('/aweme/v1/music/search?keyword=Hip-Hop');
  assert.equal(search.music_list.length,1);
  assert.equal(search.aweme_list,undefined);
  assert.equal((await call('/rest/v2/music/search', {q:'zznotfound'},'POST')).music_list.length,0);
  assert.equal((await call('/rest/v2/music/list?categoryId=doesnotexist')).music_list.length,0);
  assert.equal((await call('/aweme/v1/music/detail?music_id=20002')).music_info.id_str,'20002');
  assert.equal((await call('/aweme/v1/music/detail?music_id=bad')).status_code,1);
  assert.equal((await call('/aweme/v1/music/detail?music_id=7000000000000000001')).music_info.id_str,'7000000000000000001');
  await call('/aweme/v1/music/collect', {music_id:'20002',type:'1',uid:'test'}, 'POST');
  assert.equal((await call('/rest/v2/music/favorites?uid=test')).music_list[0].collect_stat,1);
  assert.equal((await call('/rest/v2/music/favorites?uid=other')).music_list.length,0);
  assert.equal((await call('/aweme/v1/music/detail?music_id=20002&uid=test')).music_info.collect_stat,1);
  await call('/aweme/v1/music/collect', {music_id:'20002',type:'0',uid:'test'}, 'POST');
  assert.equal((await call('/rest/v2/music/favorites?uid=test')).music_list.length,0);
  assert.ok(Array.isArray((await call('/aweme/v1/general/search?keyword=Hip-Hop')).aweme_list));
  assert.equal((await call('/rest/v2/music/hot')).music_list.length,13);
  assert.equal((await call('/aweme/v1/music/collection')).mc_list.length,8);
  console.log('OK: katalog, kategorie, wyszukiwanie, strony, szczegóły, adresy, ulubione i ogólne wyszukiwanie.');
})().catch(err=>{console.error(err);process.exitCode=1;});
