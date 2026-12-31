const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function readJsonSafe(relPath) {
  try {
    const full = path.join(ROOT, relPath);
    if (fs.existsSync(full)) {
      return JSON.parse(fs.readFileSync(full, 'utf8'));
    }
  } catch (e) {}
  return null;
}

const commentsByAweme = new Map();
const likesByAweme = new Map();
const followsByUid = new Map();
let nextCid = 800001;

function replaceCrownText(val) {
  if (typeof val !== 'string') return val;
  return val
    .replace(/NumbBreak musically crown/gi, 'Verified User')
    .replace(/musically crown/gi, 'Verified User');
}

function normalizeUser(user, fallbackHandle = 'verified_user') {
  const u = Object.assign({}, user || {});
  const uid = String(u.uid || u.user_id || '100001');
  const handle = String(u.unique_id || u.short_id || fallbackHandle);
  const nickname = replaceCrownText(String(u.nickname || handle || 'Verified User'));
  const avatarUrl = 'https://breakapi.github.io/backgroundbutton.jpg';

  u.uid = uid;
  u.user_id = uid;
  u.short_id = String(u.short_id || uid);
  u.unique_id = handle;
  u.nickname = nickname;
  u.signature = replaceCrownText(String(u.signature || 'Verified User • break.ly'));
  u.custom_verify = 'Verified User';
  u.enterprise_verify_reason = 'Verified User';
  u.verify_info = 'Verified User';
  u.verification_type = 1;
  u.is_verified = true;
  u.avatar_thumb = { uri: 'backgroundbutton', url_list: [avatarUrl] };
  u.avatar_medium = { uri: 'backgroundbutton', url_list: [avatarUrl] };
  u.avatar_larger = { uri: 'backgroundbutton', url_list: [avatarUrl] };
  return u;
}

function getAllPosts() {
  const feed = readJsonSafe('aweme/v1/feed/index.html') || { aweme_list: [] };
  const list = Array.isArray(feed.aweme_list) ? feed.aweme_list : [];
  return list.map((p) => {
    const clone = JSON.parse(JSON.stringify(p));
    clone.desc = replaceCrownText(String(clone.desc || ''));
    clone.author = normalizeUser(clone.author, 'verified_user');
    return clone;
  });
}

function getAllMusic() {
  const music = readJsonSafe('aweme/v1/music/list/index.html');
  const arr = Array.isArray(music) ? music : (music && Array.isArray(music.music_list) ? music.music_list : []);
  return arr.map((m) => {
    const clone = JSON.parse(JSON.stringify(m));
    clone.title = replaceCrownText(String(clone.title || ''));
    clone.author = replaceCrownText(String(clone.author || 'Verified User'));
    return clone;
  });
}

function getAllCategories() {
  const cat = readJsonSafe('aweme/v1/category/list/index.html');
  const arr = cat && Array.isArray(cat.category_list) ? cat.category_list : [];
  return arr.map((c) => {
    const clone = JSON.parse(JSON.stringify(c));
    clone.desc = replaceCrownText(String(clone.desc || ''));
    if (clone.challenge_info) {
      clone.challenge_info.cha_name = replaceCrownText(String(clone.challenge_info.cha_name || ''));
    }
    return clone;
  });
}

function applyLiveStats(post) {
  if (!post || typeof post !== 'object') return post;
  const id = String(post.aweme_id || '');
  const clone = JSON.parse(JSON.stringify(post));
  clone.status = 0;
  clone.comment_setting = 0;
  clone.prevent_download = false;
  delete clone.review_status;
  clone.author = normalizeUser(clone.author, 'verified_user');
  clone.statistics = clone.statistics || {};

  const cList = commentsByAweme.get(id) || [];
  if (cList.length > 0) {
    clone.statistics.comment_count = cList.length;
  }
  if (likesByAweme.has(id)) {
    const st = likesByAweme.get(id);
    clone.user_digged = st.digged ? 1 : 0;
    clone.statistics.digg_count = Math.max(0, (clone.statistics.digg_count || 0) + (st.digged ? 1 : 0));
  }
  return clone;
}

async function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try { return JSON.parse(req.body); } catch (_) {
      return Object.fromEntries(new URLSearchParams(req.body));
    }
  }
  try {
    const chunks = [];
    for await (const ch of req) chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    try { return JSON.parse(raw); } catch (_) {
      return Object.fromEntries(new URLSearchParams(raw));
    }
  } catch (_) {
    return {};
  }
}

function pickField(query, body, keys) {
  for (const k of keys) {
    const qv = query.get(k);
    if (qv !== null && String(qv).trim() !== '') return String(qv).trim();
    if (body && body[k] !== undefined && String(body[k]).trim() !== '') return String(body[k]).trim();
  }
  return '';
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const rawUrl = req.url || '/';
  const [cleanUrl, qs = ''] = rawUrl.split('?');
  const query = new URLSearchParams(qs);
  const body = await parseBody(req);

  // --- PASSPORT / LOGIN ---
  if (cleanUrl.includes('/passport/')) {
    const loginData = readJsonSafe('login.json') || {};
    const user = normalizeUser({ uid: '100001', unique_id: 'verified_user', nickname: 'Verified User' });
    return res.status(200).json({
      status_code: 0,
      message: 'success',
      data: Object.assign({}, loginData.data || {}, { user_verified: true }),
      user
    });
  }

  // --- USER PROFILE: SELF ---
  if (cleanUrl.includes('/aweme/v1/user/profile/self')) {
    const selfProfile = readJsonSafe('aweme/v1/user/profile/self/index.html') || {};
    const user = normalizeUser(selfProfile.user || { uid: '100001', unique_id: 'verified_user', nickname: 'Verified User' });
    return res.status(200).json({ status_code: 0, user });
  }

  // --- USER PROFILE: OTHER ---
  if (cleanUrl.includes('/aweme/v1/user/profile/other')) {
    const targetUid = pickField(query, body, ['user_id', 'sec_user_id', 'uid']);
    const targetHandle = pickField(query, body, ['unique_id', 'username']);
    const posts = getAllPosts();
    const match = posts.find((p) =>
      (targetUid && String(p.author?.uid) === targetUid) ||
      (targetHandle && String(p.author?.unique_id).toLowerCase() === targetHandle.toLowerCase())
    );
    const baseUser = match ? match.author : { uid: targetUid || '100001', unique_id: targetHandle || 'verified_user', nickname: 'Verified User' };
    const user = normalizeUser(baseUser);
    user.follow_status = followsByUid.get(String(user.uid)) ? 1 : 0;
    return res.status(200).json({ status_code: 0, user });
  }

  // --- USER POSTS ---
  if (cleanUrl.includes('/aweme/v1/aweme/post')) {
    const targetUid = pickField(query, body, ['user_id', 'sec_user_id', 'uid']);
    const posts = getAllPosts();
    const filtered = targetUid
      ? posts.filter((p) => String(p.author?.uid) === targetUid)
      : posts;
    const list = (filtered.length ? filtered : posts).map(applyLiveStats);
    return res.status(200).json({
      status_code: 0,
      has_more: 0,
      min_cursor: 0,
      max_cursor: list.length,
      aweme_list: list
    });
  }

  // --- FOLLOW / UNFOLLOW ---
  if (cleanUrl.includes('/aweme/v1/commit/follow/user')) {
    const uid = pickField(query, body, ['user_id', 'uid']) || '100001';
    const type = pickField(query, body, ['type']) || '1';
    const followed = type === '1';
    followsByUid.set(uid, followed);
    return res.status(200).json({ status_code: 0, follow_status: followed ? 1 : 0 });
  }

  // --- LIKE / DIGG AWEME ---
  if (cleanUrl.includes('/aweme/v1/commit/item/digg')) {
    const aid = pickField(query, body, ['aweme_id', 'item_id']) || '1000000000000000001';
    const type = pickField(query, body, ['type']) || '1';
    likesByAweme.set(aid, { digged: type === '1' });
    return res.status(200).json({ status_code: 0, status_msg: 'ok' });
  }

  // --- COMMENTS: LIST ---
  if (cleanUrl.includes('/aweme/v1/comment/list')) {
    const awemeId = pickField(query, body, ['aweme_id', 'item_id', 'group_id']);
    const list = commentsByAweme.get(awemeId) || [];
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      comments: list,
      comment_list: list,
      cursor: list.length,
      has_more: 0,
      total: list.length,
      reply_style: 2,
      extra: { now: Date.now() }
    });
  }

  // --- COMMENTS: PUBLISH ---
  if (cleanUrl.includes('/aweme/v1/comment/publish')) {
    const awemeId = pickField(query, body, ['aweme_id', 'item_id', 'group_id']) || '1000000000000000001';
    const text = pickField(query, body, ['text', 'comment_text', 'content']);
    if (!text) {
      return res.status(200).json({ status_code: 0, status_msg: 'empty', comment: null });
    }
    const comment = {
      cid: String(nextCid++),
      text,
      aweme_id: awemeId,
      create_time: Math.floor(Date.now() / 1000),
      digg_count: 0,
      user_digged: 0,
      status: 1,
      user: normalizeUser({ uid: '100001', unique_id: 'verified_user', nickname: 'Verified User' }),
      reply_comment: [],
      reply_comment_total: 0
    };
    const list = commentsByAweme.get(awemeId) || [];
    list.unshift(comment);
    commentsByAweme.set(awemeId, list);
    return res.status(200).json({
      status_code: 0,
      status_msg: 'Comment posted',
      comment,
      data: comment,
      total: list.length
    });
  }

  // --- COMMENT LIKE (DIGG) ---
  if (cleanUrl.includes('/aweme/v1/comment/digg')) {
    const cid = pickField(query, body, ['cid', 'comment_id']);
    const type = pickField(query, body, ['digg_type', 'type']) || '1';
    for (const [, list] of commentsByAweme.entries()) {
      const c = list.find((item) => String(item.cid) === cid);
      if (c) {
        if (type === '1') {
          c.digg_count = (c.digg_count || 0) + (c.user_digged ? 0 : 1);
          c.user_digged = 1;
        } else {
          c.digg_count = Math.max(0, (c.digg_count || 0) - (c.user_digged ? 1 : 0));
          c.user_digged = 0;
        }
        break;
      }
    }
    return res.status(200).json({ status_code: 0, status_msg: 'ok' });
  }

  // --- COMMENT DELETE ---
  if (cleanUrl.includes('/aweme/v1/comment/delete')) {
    const cid = pickField(query, body, ['cid', 'comment_id']);
    for (const [aid, list] of commentsByAweme.entries()) {
      const next = list.filter((item) => String(item.cid) !== cid);
      commentsByAweme.set(aid, next);
    }
    return res.status(200).json({ status_code: 0, status_msg: 'deleted' });
  }

  // --- SEARCH (VIDEOS / HASHTAGS / MUSIC / USERS) ---
  if (
    cleanUrl.includes('/aweme/v1/discover/search') ||
    cleanUrl.includes('/aweme/v1/general/search') ||
    cleanUrl.includes('/aweme/v1/search/')
  ) {
    const keyword = pickField(query, body, ['keyword', 'query', 'q', 'text']).toLowerCase();
    const allPosts = getAllPosts();
    const matchedPosts = allPosts.filter((p) => {
      if (!keyword) return true;
      const desc = String(p?.desc || '').toLowerCase();
      const author = String(p?.author?.unique_id || p?.author?.nickname || '').toLowerCase();
      const music = String(p?.music?.title || p?.music?.author || '').toLowerCase();
      return desc.includes(keyword) || author.includes(keyword) || music.includes(keyword);
    });

    const categories = getAllCategories().filter((c) => {
      if (!keyword) return true;
      const title = String(c?.challenge_info?.cha_name || c?.desc || '').toLowerCase();
      return title.includes(keyword);
    });

    const musicList = getAllMusic().filter((m) => {
      if (!keyword) return true;
      return String(m?.title || '').toLowerCase().includes(keyword) ||
        String(m?.author || '').toLowerCase().includes(keyword);
    });

    const seenUids = new Set();
    const userList = [];
    for (const p of allPosts) {
      const u = normalizeUser(p.author);
      if (!seenUids.has(u.uid)) {
        if (!keyword || u.unique_id.toLowerCase().includes(keyword) || u.nickname.toLowerCase().includes(keyword)) {
          seenUids.add(u.uid);
          userList.push({ user_info: u });
        }
      }
    }

    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      has_more: 0,
      cursor: matchedPosts.length,
      aweme_info_list: matchedPosts.map((p) => ({ aweme: applyLiveStats(p) })),
      aweme_list: matchedPosts.map(applyLiveStats),
      challenge_list: categories,
      music_list: musicList,
      user_list: userList,
      extra: { now: Date.now() }
    });
  }

  // --- MUSIC SEARCH ---
  if (cleanUrl.includes('/aweme/v1/music/search')) {
    const keyword = pickField(query, body, ['keyword', 'query', 'q']).toLowerCase();
    const musicList = getAllMusic().filter((m) => {
      if (!keyword) return true;
      return String(m?.title || '').toLowerCase().includes(keyword) ||
        String(m?.author || '').toLowerCase().includes(keyword);
    });
    return res.status(200).json({ status_code: 0, has_more: 0, music_list: musicList });
  }

  // --- CHALLENGE SEARCH ---
  if (cleanUrl.includes('/aweme/v1/challenge/search')) {
    const keyword = pickField(query, body, ['keyword', 'query', 'q']).toLowerCase();
    const categories = getAllCategories().filter((c) => {
      if (!keyword) return true;
      return String(c?.challenge_info?.cha_name || c?.desc || '').toLowerCase().includes(keyword);
    });
    return res.status(200).json({ status_code: 0, has_more: 0, challenge_list: categories });
  }

  // --- DEFAULT ---
  return res.status(200).json({
    status_code: 0,
    message: 'success',
    extra: { now: Date.now() }
  });
};
