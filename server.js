'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {promisify}=require('node:util');
const {DatabaseSync}=require('node:sqlite');
const {execFile}=require('node:child_process');
const scrypt=promisify(crypto.scrypt), run=promisify(execFile);
const ROOT=path.resolve(process.env.STATIC_ROOT||__dirname);
const DATA=path.resolve(process.env.DATA_DIR||path.join(__dirname,'breakapi-data'));
const MEDIA=path.join(DATA,'media');
fs.mkdirSync(MEDIA,{recursive:true,mode:0o700});
const PORT=Number(process.env.PORT||3000);
const ORIGIN=(process.env.PUBLIC_URL||(process.env.RAILWAY_PUBLIC_DOMAIN?'https://'+process.env.RAILWAY_PUBLIC_DOMAIN:'http://localhost:'+PORT)).replace(/\/$/,'');
if(!/^https?:\/\/[^/]+$/.test(ORIGIN)) throw Error('PUBLIC_URL must be an origin');
if(process.env.NODE_ENV==='production'&&!ORIGIN.startsWith('https://'))throw Error('Production requires HTTPS');
const db=new DatabaseSync(path.join(DATA,'accounts.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE NOT NULL,email TEXT UNIQUE COLLATE NOCASE,password TEXT NOT NULL,nickname TEXT NOT NULL,bio TEXT NOT NULL DEFAULT '',avatar TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL,file TEXT NOT NULL,cover TEXT,width INTEGER,height INTEGER,duration INTEGER,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users(id),media TEXT UNIQUE NOT NULL REFERENCES media(id),description TEXT NOT NULL,music_id TEXT,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS post_likes(pid TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,uid TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(pid,uid));
CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,pid TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,uid TEXT NOT NULL REFERENCES users(id),text TEXT NOT NULL,reply TEXT REFERENCES comments(id) ON DELETE CASCADE,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS comments_post ON comments(pid,created);
CREATE TABLE IF NOT EXISTS comment_likes(cid TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,uid TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(cid,uid));
CREATE TABLE IF NOT EXISTS private_posts(pid TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS upload_tickets(hash TEXT PRIMARY KEY,mid TEXT UNIQUE NOT NULL,uid TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL,media TEXT);

`);
const get=(q,...a)=>db.prepare(q).get(...a), all=(q,...a)=>db.prepare(q).all(...a), sql=(q,...a)=>db.prepare(q).run(...a);
const uuid=()=>crypto.randomUUID(), id=()=>String(BigInt('0x'+crypto.randomBytes(6).toString('hex'))+100000000000000n);
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const now=()=>Date.now(), clean=(v,n)=>String(v??'').trim().slice(0,n);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const json=(res,data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
const ok=(res,data={})=>json(res,{status_code:0,status_msg:'ok',code:0,success:true,...data});
const error=(res,status,msg)=>json(res,{status_code:status,error_code:status,code:status,status_msg:msg,message:'error',description:msg,success:false},status);
const rates=new Map();
function limit(key,max,interval){const t=now();if(rates.size>10000){for(const [k,v] of rates)if(v.until<t)rates.delete(k);if(rates.size>10000)fail(429,'Spróbuj później');}let r=rates.get(key);if(!r||r.until<=t)r={until:t+interval,n:0};r.n++;rates.set(key,r);if(r.n>max)fail(429,'Spróbuj później');}
function sessionHeaders(token,maxAge){
 const domain=new URL(ORIGIN).hostname;
 const attrs='; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(ORIGIN.startsWith('https:')?'; Secure; Domain='+domain:'');
 const values=['sessionid='+token+attrs,'tt_sessionid='+token+attrs];
 return {'Set-Cookie':values,'X-SS-Set-Cookie':values};
}
function auth(req,required=true){
 const h=String(req.headers.authorization||''), values=[];
 const bearer=h.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
 if(bearer)values.push(bearer);
 for(const k of ['x-tt-token','token'])if(typeof req.headers[k]==='string')values.push(req.headers[k]);
 for(const k of ['cookie','x-ss-cookie']){
  const raw=String(req.headers[k]||'');
  for(const match of raw.matchAll(/(?:^|[;,]\s*)(?:sessionid|tt_sessionid)=([a-f0-9]{64})(?=[;,]|$)/gi))values.push(match[1]);
 }
 for(const token of new Set(values)){
  if(!/^[a-f0-9]{64}$/.test(token))continue;
  const u=get('SELECT users.* FROM users JOIN sessions ON sessions.uid=users.id WHERE sessions.hash=? AND sessions.expires>?',hash(token),now());
  if(u)return {u,token};
 }
 if(required)fail(401,'Zaloguj się');return {u:null,token:null};
}
async function body(req,max=64*1024){
 const len=Number(req.headers['content-length']||0);if(len>max)fail(413,'Za duży plik');
 let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>max)fail(413,'Za duży plik');chunks.push(chunk);}
 const b=Buffer.concat(chunks),type=String(req.headers['content-type']||'');
 if(!b.length)return {};
 if(type.includes('application/json')){try{const obj=JSON.parse(b);if(!obj||typeof obj!=='object'||Array.isArray(obj))fail(400,'Nieprawidłowe dane');return obj;}catch{fail(400,'Nieprawidłowy JSON');}}
 if(type.includes('multipart/form-data')){try{const f=await new Request('http://localhost/',{method:'POST',headers:{'content-type':type},body:b}).formData();return Object.fromEntries(f);}catch{fail(400,'Nieprawidłowy formularz');}}
 if(type.includes('application/x-www-form-urlencoded'))return Object.fromEntries(new URLSearchParams(b.toString()));
 if(type.includes('video/mp4')||type.includes('image/')||type.includes('application/octet-stream'))return {file:new Blob([b],{type})};
 fail(415,'Nieobsługiwany format');
}
const staticJson=(f)=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,f),'utf8'));}catch{return null;}};
const demoFeed=()=>[];
const resource=(url)=>({uri:url,url_list:[url]});
const avatar=(u)=>u.avatar?ORIGIN+'/media/'+u.avatar:ORIGIN+'/default-avatar.png';
function profile(u){
 const a=resource(avatar(u)),count=get('SELECT COUNT(*) AS n FROM posts WHERE uid=?',u.id).n;
 return {uid:u.id,user_id:Number(u.id),user_id_str:u.id,short_id:u.id,unique_id:u.username,handle:u.username,userName:u.username,nickname:u.nickname,nick_name:u.nickname,nickName:u.nickname,name:u.nickname,screen_name:u.nickname,signature:u.bio,bio:u.bio,avatar_url:avatar(u),avatar_thumb:a,avatar_medium:a,avatar_larger:a,avatar_168x168:a,avatar_300x300:a,aweme_count:count,following_count:0,follower_count:0,total_favorited:get('SELECT COUNT(*) n FROM post_likes JOIN posts ON posts.id=post_likes.pid WHERE posts.uid=?',u.id).n,verified:false,is_verified:false};
}
async function pwHash(p,salt=crypto.randomBytes(16).toString('hex')){return salt+':'+(await scrypt(p,salt,64)).toString('hex');}
async function pwCheck(p,saved){const [salt,d]=saved.split(':');const a=Buffer.from((await pwHash(p,salt)).split(':')[1],'hex'),b=Buffer.from(d,'hex');return a.length===b.length&&crypto.timingSafeEqual(a,b);}
function loginResponse(res,u,isNew){
 const token=crypto.randomBytes(32).toString('hex');sql('DELETE FROM sessions WHERE expires<?',now());sql('INSERT INTO sessions VALUES(?,?,?)',hash(token),u.id,now()+30*86400000);
 const user=profile(u),data={...user,mobile:'',connects:[],description:u.bio,user_verified:false,error_code:0,session_key:token,token,new_user:isNew?1:0};
 for(const [name,value] of Object.entries(sessionHeaders(token,2592000)))res.setHeader(name,value);
 res.setHeader('token',token);res.setHeader('x-tt-token',token);
 ok(res,{message:'success',error_code:0,token,data,user,result:{token,sessionId:token,session_key:token,user,userInfo:user,isNewUser:isNew}});
}
function decode(v,b){if(v==='')return '';if(String(b.mix_mode)==='1'){if(!/^(?:[a-f0-9]{2})+$/i.test(v))fail(400,'Nieprawidłowe kodowanie');return Buffer.from(v,'hex').map(x=>x^5).toString('utf8');}return v;}
function creds(b){return {name:decode(String(b.username||b.user_name||b.account||b.email||''),b).trim(),email:decode(String(b.email||''),b).trim(),password:decode(String(b.password||''),b)};}
const reg=new Set(['/account/register','/passport/email/register','/passport/user/register']);
const log=new Set(['/account/login','/passport/user/login','/passport/auth/login','/passport/auth/only_login']);
function publicPost(p,viewer){
 const u=get('SELECT * FROM users WHERE id=?',p.uid), m=get('SELECT * FROM media WHERE id=?',p.media);
 const url=ORIGIN+'/media/'+m.file,cover=resource(ORIGIN+'/media/'+m.cover),play={...resource(url),width:m.width,height:m.height};
 const music=staticJson('aweme/v1/hot/music/index.html')?.music_list?.find(x=>String(x.id_str||x.id)===p.music_id);
 return {aweme_id:p.id,desc:p.description,create_time:Math.floor(p.created/1000),author:profile(u),video:{width:m.width,height:m.height,duration:m.duration,ratio:'480p',play_addr:play,play_addr_lowbr:play,download_addr:play,play_addr_h264:play,cover,origin_cover:cover,dynamic_cover:cover,has_watermark:false},music:music||{id:0,id_str:'0',title:'Oryginalny dźwięk',author:u.nickname},statistics:{aweme_id:p.id,play_count:0,digg_count:get('SELECT COUNT(*) n FROM post_likes WHERE pid=?',p.id).n,comment_count:get('SELECT COUNT(*) n FROM comments WHERE pid=?',p.id).n,share_count:0},status:{aweme_id:p.id,is_delete:false,is_private:!visiblePost(p,null)},comment_status:0,allow_comment:true,user_digged:Number(!!get('SELECT 1 FROM post_likes WHERE pid=? AND uid=?',p.id,viewer||''))};
}
function writeMedia(u,kind,filename,cover,w,h,d){
 const mid=id();sql('INSERT INTO media VALUES(?,?,?,?,?,?,?,?,?)',mid,u.id,kind,filename,cover,w,h,d,now());return mid;
}
let pendingMedia=0;
async function upload(b,u,kind){
 const file=b.file||b.image||b.video||b.data||Object.values(b).find(v=>v&&typeof v.arrayBuffer==='function');if(!file||typeof file.arrayBuffer!=='function')fail(400,'Prześlij plik w polu file');
 if(file.size===0||file.size>(kind==='avatar'?8:50)*1024*1024)fail(413,'Za duży plik');
 if(pendingMedia>=1)fail(429,'Serwer przetwarza inny plik');
 const mediaBytes=fs.readdirSync(MEDIA).reduce((total,f)=>total+fs.statSync(path.join(MEDIA,f)).size,0);
 if(mediaBytes+file.size>300*1024*1024)fail(507,'Magazyn filmów jest pełny');
 pendingMedia++;
 const tag=uuid(),tmp=path.join(MEDIA,tag+'.tmp'),name=tag+(kind==='avatar'?'.jpg':'.mp4'),out=path.join(MEDIA,name),cover=tag+'-cover.jpg';
 try{
  const bytes=Buffer.from(await file.arrayBuffer());
  let format;
  if(kind==='avatar'){
   if(bytes.subarray(0,3).equals(Buffer.from([255,216,255])))format='jpeg_pipe';
   else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))format='png_pipe';
   else if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')format='webp_pipe';
   else fail(415,'Zdjęcie musi być JPG, PNG lub WebP');
  }else if(bytes.toString('ascii',4,8)!=='ftyp')fail(415,'Film musi być MP4');
  fs.writeFileSync(tmp,bytes,{mode:0o600});
  if(kind==='avatar'){
   await run('ffmpeg',['-nostdin','-v','error','-y','-threads','2','-protocol_whitelist','file,pipe','-f',kind==='avatar'?format:'mov','-i',tmp,'-map','0:v:0','-frames:v','1','-vf','scale=400:400:force_original_aspect_ratio=decrease','-q:v','4',out],{timeout:20000});
   const mid=writeMedia(u,kind,name,null,0,0,0);sql('UPDATE users SET avatar=? WHERE id=?',name,u.id);return {mid,name};
  }
  const probe=JSON.parse((await run('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','mov','-show_entries','format=duration:stream=codec_type,width,height','-of','json',tmp],{timeout:10000})).stdout);
  const dur=Number(probe.format?.duration),v=probe.streams?.find(s=>s.codec_type==='video');
  if(!v||!Number.isFinite(dur)||dur<=0||dur>180||v.width>4096||v.height>4096)fail(400,'Film: maksymalnie 3 minuty, 4096 px');
  await run('ffmpeg',['-nostdin','-v','error','-y','-threads','2','-protocol_whitelist','file,pipe','-f',kind==='avatar'?format:'mov','-i',tmp,'-map','0:v:0','-map','0:a:0?','-vf','scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=25','-c:v','libx264','-threads','2','-preset','veryfast','-crf','25','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-movflags','+faststart',out],{timeout:120000});
  await run('ffmpeg',['-nostdin','-v','error','-y','-i',out,'-frames:v','1','-vf','scale=360:360:force_original_aspect_ratio=decrease',path.join(MEDIA,cover)],{timeout:10000});
  const p=JSON.parse((await run('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,width,height','-of','json',out],{timeout:10000})).stdout),s=p.streams.find(x=>x.codec_type==='video');
  const mid=writeMedia(u,kind,name,cover,s.width,s.height,Math.round(Number(p.format.duration)*1000));return {mid,name,cover};
 }catch(e){for(const f of [out,path.join(MEDIA,cover)])fs.rmSync(f,{force:true});if(e.status)throw e;fail(400,'Nie można przetworzyć tego pliku');}finally{fs.rmSync(tmp,{force:true});pendingMedia--;}
}
function publish(u,b){
 const material=String(b.material_id||''),mid=String(b.media_id||b.video_id||b.videoId||get('SELECT media FROM upload_tickets WHERE mid=? AND uid=?',material,u.id)?.media||'');
 if(!get('SELECT id FROM media WHERE id=? AND uid=? AND kind=?',mid,u.id,'video'))fail(404,'Nie znaleziono przesłanego filmu');
 const existing=get('SELECT * FROM posts WHERE media=?',mid);if(existing)return publicPost(existing,u.id);
 const pid=id();sql('INSERT INTO posts VALUES(?,?,?,?,?,?)',pid,u.id,mid,clean(b.desc||b.description||b.text,500),clean(b.music_id,60)||null,now());
 if(String(b.is_private||'0')!=='0')sql('INSERT INTO private_posts VALUES(?)',pid);
 return publicPost(get('SELECT * FROM posts WHERE id=?',pid),u.id);
}
function postId(b){return String(b.aweme_id||b.item_id||b.group_id||'');}
function mustPost(pid,viewer){const p=get('SELECT * FROM posts WHERE id=?',pid);if(!p||(!visiblePost(p,viewer)))fail(404,'Nie znaleziono filmu');return p;}
function visiblePost(p,viewer){return !get('SELECT 1 FROM private_posts WHERE pid=?',p.id)||p.uid===viewer;}
function pageParams(q){return {cursor:Math.min(1000000,Math.max(0,Number.parseInt(q.cursor)||0)),count:Math.min(50,Math.max(1,Number.parseInt(q.count)||20))};}
function postList(posts,q,viewer){const {cursor,count}=pageParams(q),list=posts.filter(p=>visiblePost(p,viewer));return {aweme_list:list.slice(cursor,cursor+count).map(p=>publicPost(p,viewer)),has_more:Number(cursor+count<list.length),min_cursor:cursor,max_cursor:cursor+count,cursor:cursor+count};}
function commentView(c,viewer){return {cid:c.id,aweme_id:c.pid,text:c.text,create_time:Math.floor(c.created/1000),user:profile(get('SELECT * FROM users WHERE id=?',c.uid)),status:1,digg_count:get('SELECT COUNT(*) n FROM comment_likes WHERE cid=?',c.id).n,user_digged:Number(!!get('SELECT 1 FROM comment_likes WHERE cid=? AND uid=?',c.id,viewer||'')),reply_id:c.reply||'0',reply_comment:[],text_extra:[]};}
function setLike(table,column,key,uid,kind){if(!['0','1'].includes(String(kind)))fail(400,'Nieprawidłowa reakcja');if(String(kind)==='1')sql('INSERT OR IGNORE INTO '+table+'('+column+',uid) VALUES(?,?)',key,uid);else sql('DELETE FROM '+table+' WHERE '+column+'=? AND uid=?',key,uid);}
async function social(req,res,p,q,method,ip){
 const viewer=auth(req,false).u;
 if(['/2/auth/logout','/2/user/logout','/account/logout','/passport/user/logout','/passport/logout'].includes(p)){
  if(!['GET','POST'].includes(method))fail(405,'Użyj POST');
  if(req.headers['sec-fetch-site']==='cross-site')fail(403,'Nieprawidłowe źródło żądania');
  const {token}=auth(req,false);if(token)sql('DELETE FROM sessions WHERE hash=?',hash(token));
  for(const [name,value] of Object.entries(sessionHeaders('',0)))res.setHeader(name,value);
  ok(res,{message:'success',error_code:0,data:{error_code:0}});return true;
 }
 if(p==='/private_message/account/logout_notify'){
  ok(res,{message:'success'});return true;
 }
 if(['/aweme/v1/commit/item/digg','/aweme/v1/aweme/digg','/aweme/v1/aweme/like'].includes(p)){
  if(!['POST','GET'].includes(method))fail(405,'Użyj POST');if(req.headers['sec-fetch-site']==='cross-site')fail(403,'Nieprawidłowe źródło żądania');const {u}=auth(req);limit('like:'+u.id,150,60000);
  const b={...q,...(method==='POST'?await body(req):{})},pid=postId(b);mustPost(pid,u.id);const kind=b.type??b.digg_type??b.like_type;
  setLike('post_likes','pid',pid,u.id,kind);ok(res,{user_digged:Number(kind),digg_count:get('SELECT COUNT(*) n FROM post_likes WHERE pid=?',pid).n});return true;
 }
 if(['/aweme/v1/aweme/favorite','/aweme/v1/aweme/listcollection'].includes(p)&&method==='GET'){
  const uid=String(q.user_id||q.uid||viewer?.id||'');if(!viewer||uid!==viewer.id){ok(res,postList([],q,viewer?.id));return true;}
  const posts=all('SELECT posts.* FROM posts JOIN post_likes ON posts.id=post_likes.pid WHERE post_likes.uid=? ORDER BY posts.created DESC LIMIT 1000',uid);
  ok(res,postList(posts,q,uid));return true;
 }
 if(p==='/aweme/v1/comment/list'||p==='/aweme/v1/comment/story/replylist'){
  if(method!=='GET')fail(405,'Użyj GET');let pid=postId(q),reply=String(q.comment_id||'');if(reply)pid=get('SELECT pid FROM comments WHERE id=?',reply)?.pid||'';
  mustPost(pid,viewer?.id);const {cursor,count}=pageParams(q),rows=reply?all('SELECT * FROM comments WHERE pid=? AND reply=? ORDER BY created ASC LIMIT ? OFFSET ?',pid,reply,count+1,cursor):all('SELECT * FROM comments WHERE pid=? ORDER BY created DESC LIMIT ? OFFSET ?',pid,count+1,cursor);
  ok(res,{comments:rows.slice(0,count).map(c=>commentView(c,viewer?.id)),total:get('SELECT COUNT(*) n FROM comments WHERE pid=?',pid).n,cursor:cursor+Math.min(count,rows.length),has_more:Number(rows.length>count)});return true;
 }
 if(p==='/aweme/v1/comment/publish'){
  if(method!=='POST')fail(405,'Użyj POST');const {u}=auth(req);limit('comment:'+u.id,20,60000);
  const b={...q,...await body(req)},pid=postId(b),content=clean(b.text,500),reply=String(b.reply_id||'0');mustPost(pid,u.id);
  if(!content)fail(400,'Komentarz nie może być pusty');if(reply!=='0'&&!get('SELECT 1 FROM comments WHERE id=? AND pid=?',reply,pid))fail(404,'Nie znaleziono komentarza');
  if(String(b.is_self_see||'0')==='1')fail(400,'Komentarze prywatne nie są obsługiwane');
  const cid=id();sql('INSERT INTO comments VALUES(?,?,?,?,?,?)',cid,pid,u.id,content,reply==='0'?null:reply,now());
  ok(res,{comment:commentView(get('SELECT * FROM comments WHERE id=?',cid),u.id)});return true;
 }
 if(p==='/aweme/v1/comment/delete'||p==='/aweme/v1/comment/digg'){
  if(!['POST','GET'].includes(method))fail(405,'Użyj POST');if(req.headers['sec-fetch-site']==='cross-site')fail(403,'Nieprawidłowe źródło żądania');const {u}=auth(req);limit('comment-action:'+u.id,100,60000);
  const b={...q,...(method==='POST'?await body(req):{})},cid=String(b.cid||''),c=get('SELECT * FROM comments WHERE id=?',cid);if(!c)fail(404,'Nie znaleziono komentarza');const post=mustPost(c.pid,u.id);
  if(p.endsWith('/delete')){if(c.uid!==u.id&&post.uid!==u.id)fail(403,'Brak uprawnień');sql('DELETE FROM comments WHERE id=?',cid);ok(res);return true;}
  const kind=b.digg_type??b.type;setLike('comment_likes','cid',cid,u.id,kind);ok(res,{user_digged:Number(kind),digg_count:get('SELECT COUNT(*) n FROM comment_likes WHERE cid=?',cid).n});return true;
 }
 if(p==='/aweme/v1/create/video'&&method==='GET'){
  const {u}=auth(req);limit('upload-ticket:'+u.id,12,3600000);
  sql('DELETE FROM upload_tickets WHERE expires<?',now());
  const mid=id(),ticket=crypto.randomBytes(32).toString('hex'),link=ORIGIN+'/upload/'+ticket;
  sql('INSERT INTO upload_tickets VALUES(?,?,?,?,?)',hash(ticket),mid,u.id,now()+15*60000,null);
  ok(res,{material_id:mid,upload_url:link,url_list:[{url:link,ip:'',timeout:120}],video_id:mid});return true;
 }
 if(/^\/upload\/[a-f0-9]{64}$/.test(p)){
  if(!['POST','PUT'].includes(method))fail(405,'Użyj POST');const ticket=get('SELECT * FROM upload_tickets WHERE hash=? AND expires>?',hash(p.slice(8)),now());if(!ticket)fail(404,'Wygasły link przesyłania');
  if(viewer&&viewer.id!==ticket.uid)fail(403,'Brak uprawnień');
  if(ticket.media){ok(res,{material_id:ticket.mid,video_id:ticket.media,uri:ticket.media,message:'success'});return true;}
  const u=get('SELECT * FROM users WHERE id=?',ticket.uid);if(!u)fail(404,'Nie znaleziono konta');
  limit('upload:'+u.id,12,3600000);const b=await body(req,51*1024*1024),m=await upload(b,u,'video');
  sql('UPDATE upload_tickets SET media=? WHERE hash=?',m.mid,ticket.hash);
  ok(res,{material_id:ticket.mid,video_id:m.mid,uri:m.mid,message:'success',data:{video_id:m.mid}});return true;
 }
 return false;
}

function stream(req,res,f){
 const type={'.mp4':'video/mp4','.mp3':'audio/mpeg','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.json':'application/json; charset=utf-8','.html':'application/json; charset=utf-8'}[path.extname(f)];
 if(!type||!fs.existsSync(f)||!fs.statSync(f).isFile())fail(404,'Nie znaleziono');
 const size=fs.statSync(f).size;let start=0,end=size-1,status=200;
 const r=req.headers.range;
 if(r){const m=r.match(/^bytes=(\d+)-(\d*)$/);if(!m){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();}start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),end):end;if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();}status=206;}
 const headers={'Content-Type':type,'Accept-Ranges':'bytes','Content-Length':end-start+1,'X-Content-Type-Options':'nosniff'};if(status===206)headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
 res.writeHead(status,headers);if(req.method==='HEAD')return res.end();fs.createReadStream(f,{start,end}).pipe(res);
}
function isAdult(birth){
   const v=String(birth||''),match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
   let eligible=false;
   if(match){
    const y=Number(match[1]),m=Number(match[2]),d=Number(match[3]);
    const date=new Date(Date.UTC(y,m-1,d)),today=new Date();
    if(y>=1900&&date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d&&date<=today){
     let years=today.getUTCFullYear()-y;
     if(today.getUTCMonth()<m-1||(today.getUTCMonth()===m-1&&today.getUTCDate()<d))years--;
     eligible=years>=18;
    }
   }
   return eligible;
}
function signupPage(req,res){
 const nonce=crypto.randomBytes(18).toString('base64');
 const html=`<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Konto Break.ly</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#f4f4f7;color:#232334;font:16px system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:24px}main{background:white;border:1px solid #e3e3ed;border-radius:20px;padding:24px;width:min(100%,420px);box-shadow:0 12px 40px #20203e10}.brand{font-size:27px;font-weight:850;letter-spacing:-1px;color:#4344a5;margin:0 0 16px}h1{font-size:24px;margin:0 0 12px}p{line-height:1.45;color:#56566b}label{display:block;font-size:14px;font-weight:650;margin-top:14px}input{width:100%;margin-top:5px;border:1px solid #c9c9d6;border-radius:9px;padding:12px;background:#fff;color:#222;font:inherit}button{width:100%;border:0;border-radius:9px;padding:13px;font:inherit;font-weight:700;cursor:pointer;background:#4344a5;color:white;margin-top:20px}button:disabled{opacity:.6}button.secondary{margin-top:10px;background:#efeff7;color:#34347c}#status{overflow-wrap:anywhere;min-height:1.3em}small{display:block;line-height:1.5;color:#67677b;margin-top:16px}[hidden]{display:none!important}</style></head>
<body><main><p class="brand">Break.ly</p><h1 id="heading">Utwórz konto</h1><p id="intro">Konto na Twoim serwerze BreakAPI. Nie używaj hasła do Gmaila ani innych serwisów.</p>
<form id="form" autocomplete="on">
<div id="newFields"><label for="username">Nazwa użytkownika</label><input id="username" autocomplete="username" minlength="3" maxlength="30" pattern="[a-zA-Z0-9_.]{3,30}" required>
<label for="birthday">Data urodzenia</label><input required id="birthday" type="date" autocomplete="bday" min="1900-01-01"></div>
<label for="email">E-mail</label><input id="email" type="email" autocomplete="email" maxlength="254" required>
<label for="password">Hasło Break.ly</label><input id="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
<button id="submit" type="submit">Utwórz konto</button></form>
<p id="status" role="status" aria-live="polite"></p><button id="switch" type="button" class="secondary">Mam już konto – zaloguj się</button><small>Wersja testowa 18+. E-mail nie jest weryfikowany; nie ma wysyłania kodów ani odzyskiwania hasła przez pocztę.</small>
</main><script nonce="${nonce}">const $=id=>document.getElementById(id);let login=false,busy=false;
$('switch').onclick=()=>{if(busy)return;login=!login;$('newFields').hidden=login;$('username').required=!login;$('birthday').required=!login;$('password').autocomplete=login?'current-password':'new-password';$('heading').textContent=login?'Zaloguj się':'Utwórz konto';$('submit').textContent=$('heading').textContent;$('switch').textContent=login?'Nie mam konta – zarejestruj się':'Mam już konto – zaloguj się';$('status').textContent='';};
$('form').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;$('submit').disabled=true;$('status').textContent='Proszę czekać…';try{const data={email:$('email').value,password:$('password').value};if(!login){data.username=$('username').value;data.birthday=$('birthday').value;}const r=await fetch(login?'/account/login':'/account/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),credentials:'same-origin'});const j=await r.json();if(!r.ok||!j.success)throw Error(j.status_msg||'Nie udało się');$('password').value='';$('status').textContent=(login?'Zalogowano: ':'Utworzono konto: ')+'@'+j.user.unique_id+'. Możesz wrócić do Break.ly i spróbować się zalogować.';}catch(err){$('status').textContent=err.message;}finally{busy=false;$('submit').disabled=false;}};
</script></body></html>`;
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(html);
}

const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'), p=url.pathname.replace(/\/+$/,'')||'/', q=Object.fromEntries(url.searchParams), method=req.method;
  const ip=req.socket.remoteAddress;
  if(!['GET','HEAD'].includes(method)&&req.headers.origin&&req.headers.origin!==ORIGIN)fail(403,'Nieprawidłowe źródło żądania');
  if(p==='/signup'&&method==='GET')return signupPage(req,res);
  if(p==='/health')return ok(res,{database:'ok',session_protocol:'legacy-cookie-v2',social_protocol:'social-v1'});
  if(p==='/aweme/v1/user'||p==='/passport/user/login'){
   res.once('finish',()=>console.info('Session diagnostic',method,p,res.statusCode,'cookie='+Boolean(req.headers.cookie),'ssCookie='+Boolean(req.headers['x-ss-cookie']),'authHeader='+Boolean(req.headers.authorization||req.headers['x-tt-token']||req.headers.token)));
  }
  // The legacy client validates a YYYY-MM-DD birthday via this GET endpoint.
  // This private beta is for adults only; never grant eligibility on invalid/future dates.
  if(p==='/aweme/v1/register/verification/age'){
   if(method!=='GET')fail(405,'Użyj GET');
   limit('age-check:'+ip,60,15*60000);
   const eligible=isAdult(q.birthday);
   return ok(res,{is_eligible:eligible});
  }

  // Legacy Android client: GET email-registered, mix_mode=1 is XOR-5 hexadecimal.
  if(p==='/aweme/v1/passport/email-registered'){
   if(method!=='GET')fail(405,'Użyj GET');
   limit('email-check:'+ip,15,15*60000);
   const email=decode(String(q.email||''),q).trim();
   if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Nieprawidłowy e-mail');
   return ok(res,{is_registered:!!get('SELECT 1 FROM users WHERE email=?',email)});
  }

  if(reg.has(p)||log.has(p)){
   if(method!=='POST')fail(405,'Użyj POST');
   limit('login:'+ip,25,15*60000);
   if('password' in q)fail(400,'Hasło musi być przesłane w treści żądania');
   const b=await body(req),c=creds(b);
   if(reg.has(p)){
    limit('signup:'+ip,5,3600000);
    if(!isAdult(b.birthday))fail(400,'Podaj prawidłową datę urodzenia (18+)');
    const email=c.email||(/@/.test(c.name)?c.name:'');
    const username=String(b.unique_id||b.handle||(!c.name.includes('@')?c.name:'user_'+crypto.randomBytes(5).toString('hex'))).toLowerCase();
    if(!/^[a-z0-9_.]{3,30}$/.test(username)||c.password.length<8||c.password.length>128||!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Nazwa: 3–30 znaków, hasło: 8–128 znaków');
    const password=await pwHash(c.password),uid=id();
    try{sql('INSERT INTO users(id,username,email,password,nickname) VALUES(?,?,?,?,?)',uid,username,email||null,password,clean(b.nickname,50)||username);}catch(e){if(String(e.message).includes('UNIQUE'))fail(409,'Konto już istnieje');throw e;}
    return loginResponse(res,get('SELECT * FROM users WHERE id=?',uid),true);
   }
   if(c.password.length>128)fail(400,'Nieprawidłowe dane');
   const u=get('SELECT * FROM users WHERE username=? OR email=?',c.name,c.name);
   const valid=await pwCheck(c.password,u?.password||'00000000000000000000000000000000:'+('0'.repeat(128)));
   if(!u||!valid)fail(401,'Nieprawidłowy login lub hasło');
   return loginResponse(res,u,false);
  }
  if(await social(req,res,p,q,method,ip))return;
  if(['/account/logout','/passport/user/logout','/passport/logout'].includes(p)){
   if(method!=='POST')fail(405,'Użyj POST');
   const {token}=auth(req);sql('DELETE FROM sessions WHERE hash=?',hash(token));
   for(const [name,value] of Object.entries(sessionHeaders('',0)))res.setHeader(name,value);return ok(res);
  }
  if(['/account/me','/aweme/v1/user/profile/self','/2/user/info'].includes(p)){
   const {u}=auth(req);return ok(res,{user:profile(u),data:profile(u)});
  }
  if(p==='/aweme/v1/user'||/^\/aweme\/v1\/user\/\d+$/.test(p)){
   const uid=q.user_id||q.uid||p.match(/\/(\d+)$/)?.[1];
   const u=uid?get('SELECT * FROM users WHERE id=?',String(uid)):auth(req,false).u;
   if(u)return ok(res,{user:profile(u),data:profile(u)});
   if(!uid)fail(401,'Zaloguj się');
   const demo=demoFeed().find(a=>a.author?.uid===uid)?.author;
   if(demo)return ok(res,{user:demo});
   fail(404,'Nie znaleziono konta');
  }
  if(['/account/profile','/aweme/v1/commit/user','/aweme/v1/commit/user/extra','/2/user/update/v2'].includes(p)){
   if(!['POST','PATCH'].includes(method))fail(405,'Użyj POST');
   const {u}=auth(req),b=await body(req);
   const nick=b.nickname??b.nick_name??b.name, bio=b.signature??b.bio??b.description;
   if(nick!==undefined&&!clean(nick,50))fail(400,'Nazwa nie może być pusta');
   sql('UPDATE users SET nickname=?,bio=? WHERE id=?',nick===undefined?u.nickname:clean(nick,50),bio===undefined?u.bio:clean(bio,160),u.id);
   const user=profile(get('SELECT * FROM users WHERE id=?',u.id));return ok(res,{user,data:user});
  }
  if(['/account/avatar','/aweme/v1/upload/image','/2/user/upload_photo','/2/data/upload_image','/upload/image'].includes(p)){
   if(method!=='POST')fail(405,'Użyj POST');
   const {u}=auth(req);limit('upload:'+u.id,12,3600000);
   const m=await upload(await body(req,9*1024*1024),u,'avatar'),link=ORIGIN+'/media/'+m.name,a=resource(link);
   return ok(res,{uri:link,url:link,avatar_uri:link,avatar_url:link,avatar:a,data:{uri:link,url:link,avatar_uri:link,url_list:[link]},user:profile(get('SELECT * FROM users WHERE id=?',u.id))});
  }
  if(['/account/video','/aweme/v1/create/video','/aweme/v1/upload/file','/account/post'].includes(p)){
   if(method!=='POST')fail(405,'Użyj POST');
   const {u}=auth(req);limit('upload:'+u.id,12,3600000);
   const b=await body(req,51*1024*1024),m=await upload(b,u,'video'),data={media_id:m.mid,video_id:m.mid,uri:m.mid,url:ORIGIN+'/media/'+m.name,cover_url:ORIGIN+'/media/'+m.cover};
   if(p==='/account/post'){const post=publish(u,{...b,media_id:m.mid});return ok(res,{aweme:post,aweme_id:post.aweme_id,data:post});}
   return ok(res,{...data,data});
  }
  if(['/account/publish','/aweme/v1/create/aweme'].includes(p)){
   if(method!=='POST')fail(405,'Użyj POST');
   const {u}=auth(req),post=publish(u,{...q,...await body(req)});return ok(res,{aweme:post,aweme_id:post.aweme_id,data:post});
  }
  if(['/account/delete','/aweme/v1/aweme/delete'].includes(p)){
   if(method!=='POST'&&method!=='DELETE')fail(405,'Użyj POST');
   const {u}=auth(req),b=await body(req),pid=String(b.aweme_id||q.aweme_id||'');
   const post=get('SELECT * FROM posts WHERE id=? AND uid=?',pid,u.id);if(!post)fail(404,'Nie znaleziono filmu');
   const m=get('SELECT * FROM media WHERE id=?',post.media);db.exec('BEGIN');try{sql('DELETE FROM posts WHERE id=?',pid);sql('DELETE FROM media WHERE id=?',m.id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
   for(const f of [m.file,m.cover])fs.rmSync(path.join(MEDIA,f),{force:true});return ok(res);
  }
  if(['/aweme/v1/feed','/aweme/v1/fresh/feed','/aweme/v1/nearby/feed','/aweme/v1/follow/feed','/aweme/v1/aweme/post'].includes(p)){
   const uid=q.user_id||q.uid||(p.endsWith('/post')?auth(req,false).u?.id:null);
   let posts=uid?all('SELECT * FROM posts WHERE uid=? ORDER BY created DESC LIMIT 100',String(uid)):all('SELECT * FROM posts ORDER BY created DESC LIMIT 100');
   let demos=demoFeed();if(uid)demos=demos.filter(a=>a.author?.uid===uid);
   if(p.endsWith('/post')&&!uid)fail(401,'Zaloguj się');
   const merged=[...posts.filter(p=>visiblePost(p,auth(req,false).u?.id)).map(p=>publicPost(p,auth(req,false).u?.id)),...demos],cursor=Math.max(0,Number(q.cursor||0)||0),count=Math.min(50,Math.max(1,Number(q.count||20)||20));
   return ok(res,{aweme_list:merged.slice(cursor,cursor+count),has_more:Number(cursor+count<merged.length),min_cursor:cursor,max_cursor:cursor+count,cursor:cursor+count});
  }
  if(p==='/aweme/v1/aweme/detail'){
   const pid=String(q.aweme_id||q.item_id||''),post=get('SELECT * FROM posts WHERE id=?',pid),a=post&&visiblePost(post,auth(req,false).u?.id)?publicPost(post,auth(req,false).u?.id):null;
   if(!a)fail(404,'Nie znaleziono filmu');return ok(res,{aweme_detail:a});
  }
  if(p==='/aweme/v1/music/list'||p==='/aweme/v1/music/search'){
   const original=staticJson(p.slice(1)+'/index.html')||{},tracks=staticJson('aweme/v1/hot/music/index.html')?.music_list||[];
   let list=tracks;
   if(p.endsWith('/list')&&(q.mc_id||q.collection_id)){const groups=staticJson('music-data/playlists.json')||[];const g=groups.find(g=>String(g.id)===String(q.mc_id||q.collection_id));list=g?.music_list||[];}
   if(p.endsWith('/search')){const term=String(q.keyword||q.query||q.search_key||'').toLowerCase();list=tracks.filter(x=>JSON.stringify([x.title,x.author]).toLowerCase().includes(term));}
   return ok(res,{...original,music_list:list,music:list,has_more:0});
  }
  if(['/aweme/v1/general/search','/aweme/v1/discover/search','/aweme/v1/search/item'].includes(p)){
   const term=clean(q.keyword||q.query||q.search_key,100).toLowerCase();
   const users=all('SELECT * FROM users WHERE instr(lower(username),?)>0 OR instr(lower(nickname),?)>0 LIMIT 50',term,term).map(profile);
   const posts=all('SELECT * FROM posts WHERE instr(lower(description),?)>0 ORDER BY created DESC LIMIT 50',term).filter(p=>visiblePost(p,auth(req,false).u?.id)).map(p=>publicPost(p,auth(req,false).u?.id));
   const orig=staticJson(p.slice(1)+'/index.html')||{};
   return ok(res,{...orig,user_list:[...users,...(orig.user_list||[])],aweme_list:posts,has_more:0});
  }
  if(p.startsWith('/media/')){
   if(!['GET','HEAD'].includes(method))fail(405,'Użyj GET');
   const name=p.slice(7);if(!/^[a-f0-9-]+(?:-cover)?\.(?:jpg|mp4)$/.test(name))fail(404,'Nie znaleziono');
   const m=get('SELECT * FROM media WHERE file=? OR cover=?',name,name);
   if(!m)fail(404,'Nie znaleziono');
   if(m.kind==='video'&&(!get('SELECT id FROM posts WHERE media=?',m.id)||get('SELECT 1 FROM private_posts JOIN posts ON posts.id=private_posts.pid WHERE posts.media=?',m.id))&&auth(req,false).u?.id!==m.uid)fail(404,'Nie znaleziono');
   return stream(req,res,path.join(MEDIA,name));
  }
  if(!['GET','HEAD'].includes(method))fail(404,'Nieobsługiwany endpoint');
  if(p==='/default-avatar.png')return stream(req,res,path.join(__dirname,'default-avatar.png'));
  // Static allowlist: original API and public media only; never serve code or SQLite.
  if(p==='/'||/^\/aweme\/v[12]\/[a-zA-Z0-9_/-]+$/.test(p)){
   const f=p==='/'?'index.html':p.slice(1)+'/index.html';if(!staticJson(f))fail(404,'Nie znaleziono');return stream(req,res,path.join(ROOT,f));
  }
  if(/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:mp4|mp3|jpg|jpeg|png|json)$/.test(p)&&!p.includes('..')&&!p.startsWith('/breakapi-data/')&&!/\/(?:package(?:-lock)?|login)\.json$/.test(p))return stream(req,res,path.join(ROOT,p.slice(1)));
  fail(404,'Nie znaleziono');
 }catch(e){if(!res.headersSent){if(!e.status)console.error('Request error:',e.message);error(res,e.status||500,e.status?e.message:'Błąd serwera');}else res.destroy();}
});
server.requestTimeout=180000;
server.listen(PORT,process.env.HOST||'0.0.0.0',()=>console.log('BreakAPI listening on '+PORT));
