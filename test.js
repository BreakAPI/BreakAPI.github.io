'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'breakapi-test-')),port=32191,base='http://127.0.0.1:'+port;
let proc;
async function start(){
 proc=spawn(process.execPath,[path.join(__dirname,'server.js')],{env:{...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),PUBLIC_URL:base,DATA_DIR:path.join(temp,'db'),STATIC_ROOT:process.env.STATIC_ROOT||__dirname},stdio:'inherit'});
 for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,50));}throw Error('server startup');
}
async function stop(){if(proc&&!proc.killed){proc.kill();await new Promise(r=>proc.once('exit',r));}}
async function req(p,b,token,status=200){
 const opt={headers:{}};if(token)opt.headers.Authorization='Bearer '+token;
 if(b!==undefined){opt.method='POST';if(b instanceof FormData)opt.body=b;else{opt.headers['Content-Type']='application/json';opt.body=JSON.stringify(b);}}
 const r=await fetch(base+p,opt),data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data;
}
(async()=>{
 try{
 await start();const a=await req('/passport/email/register/',{username:'alice',email:'alice@example.invalid',password:'test-password-A'});
 const b=await req('/account/register',{username:'bob',password:'test-password-B'});
 assert.notEqual(a.token,b.token);assert.notEqual(a.user.uid,b.user.uid);
 await req('/account/register',{username:'alice',password:'test-password-C'},null,409);
 await req('/account/login',{username:'alice',password:'wrong'},null,401);
 await req('/account/me',undefined,null,401);
 await req('/aweme/v1/commit/user/',{nickname:'Alice New',signature:'Mój opis',uid:b.user.uid},a.token);
 assert.equal((await req('/account/me',undefined,b.token)).user.nickname,'bob');
 const photo=new FormData();photo.set('file',new Blob([fs.readFileSync(path.join(__dirname,'default-avatar.png'))],{type:'image/png'}),'avatar.png');
 await req('/aweme/v1/upload/image/',photo,a.token);
 const u=await req('/account/me',undefined,a.token);assert.equal(u.user.signature,'Mój opis');assert.ok(u.user.avatar_url.includes('/media/'));
 const video=path.join(temp,'test.mp4');execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=blue:s=240x320:r=20','-t','1','-c:v','libx264','-pix_fmt','yuv420p',video]);
 const form=new FormData();form.set('file',new Blob([fs.readFileSync(video)],{type:'video/mp4'}),'test.mp4');
 const m=await req('/aweme/v1/create/video/',form,a.token);
 await req('/aweme/v1/create/aweme/',{video_id:m.video_id},b.token,404);
 const p=await req('/aweme/v1/create/aweme/',{video_id:m.video_id,desc:'Mój pierwszy film'},a.token);
 assert.equal(p.aweme.author.uid,a.user.uid);
 assert.ok((await req('/aweme/v1/feed/')).aweme_list.some(x=>x.aweme_id===p.aweme_id));
 assert.ok((await req('/aweme/v1/aweme/post/?user_id='+a.user.uid)).aweme_list.some(x=>x.aweme_id===p.aweme_id));
 const media=await fetch(p.aweme.video.play_addr.url_list[0],{headers:{Range:'bytes=0-99'}});assert.equal(media.status,206);assert.equal((await media.arrayBuffer()).byteLength,100);
 await req('/account/delete',{aweme_id:p.aweme_id},b.token,404);
 const music=await req('/aweme/v1/music/list/');
 if(process.env.STATIC_ROOT)assert.ok(music.music_list.length>=9);
 await stop();await start();
 const after=await req('/passport/user/login/',{username:'alice',password:'test-password-A'});assert.equal(after.user.signature,'Mój opis');
 assert.ok((await req('/aweme/v1/feed/')).aweme_list.some(x=>x.aweme_id===p.aweme_id));
 await req('/account/logout',{},after.token);await req('/account/me',undefined,after.token,401);
 console.log('PASS: signup, login, duplicate, wrong password, identity isolation, profile, avatar, video upload/publish, feed, range, authorization, persistence, logout, music');
 }finally{await stop();fs.rmSync(temp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
