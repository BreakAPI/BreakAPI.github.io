'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const handler=require('../api/index');
async function call(url, body={}, method='GET') {
 const req={url,body,method,headers:{host:'breakapi.example.test'}};
 const res={headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.statusCode=n;return this},json(v){this.value=v;return this},end(){return this}};
 await handler(req,res); assert.equal(res.statusCode,200); return res.value;
}
(async()=>{
 const all=await call('/aweme/v1/hot/music/');
 assert.equal(all.music_list.length,10);
 assert.equal(all.music_list.filter(m=>!m.is_demo).length,9);
 assert.equal(new Set(all.music_list.map(m=>m.id_str)).size,10);
 const groups=await call('/aweme/v1/music/collection/');
 assert.equal(groups.mc_list.length,12); assert.equal(groups.has_more,false);
 for(const g of groups.mc_list){
  const q=await call('/aweme/v1/music/list?mc_id='+g.id_str);
  const p=await call('/aweme/v1/music/list/'+g.id_str);
  const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'..','aweme','v1','music','list',g.id_str,'index.html'),'utf8'));
  assert.equal(q.mc_info.id_str,g.id_str);
  assert.deepEqual(q.music_list.map(m=>m.id_str),fixture.music_list.map(m=>m.id_str));
  assert.deepEqual(p.music_list.map(m=>m.id_str),q.music_list.map(m=>m.id_str));
  assert.equal(g.music_count,q.music_list.length);
  assert.equal(q.has_more,0);
 }
 assert.equal((await call('/aweme/v1/music/list?mc_id=4')).music_list.length,0);
 assert.deepEqual((await call('/aweme/v1/music/list?mc_id=10')).music_list.map(m=>m.id_str),['10007','10010']);
 assert.equal((await call('/aweme/v1/music/search?keyword=Adele')).music_list[0].id_str,'10008');
 assert.equal((await call('/aweme/v1/music/detail?music_id=10011')).music_info.id_str,'10011');
 assert.equal((await call('/aweme/v1/music/list?mc_id=99')).music_list.length,0);
 await call('/aweme/v1/music/collect',{music_id:'10007',type:'1',uid:'test'},'POST');
 assert.equal((await call('/rest/v2/music/favorites?uid=test')).music_list[0].id_str,'10007');
 assert.equal((await call('/rest/v2/music/favorites?uid=other')).music_list.length,0);
 console.log('OK: 9 songs plus sample, 12 playlists, counts, query/path filtering, search, details, favorites.');
})().catch(e=>{console.error(e);process.exitCode=1});
