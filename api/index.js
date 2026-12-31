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
const sharesByAweme = new Map();
let nextCid = 900001;

let cachedPosts = null;
let cachedMusic = null;
let cachedCategories = null;

function getPosts() {
  if (cachedPosts) return cachedPosts;
  const feed = readJsonSafe('aweme/v1/feed/index.html') || {};
  cachedPosts = Array.isArray(feed.aweme_list) ? feed.aweme_list : [];
  return cachedPosts;
}

function getMusic() {
  if (cachedMusic) return cachedMusic;
  const m = readJsonSafe('aweme/v1/music/list/index.html');
  if (Array.isArray(m)) cachedMusic = m;
  else if (m && Array.isArray(m.music_list)) cachedMusic = m.music_list;
  else cachedMusic = [];
  return cachedMusic;
}

function getCategories() {
  if (cachedCategories) return cachedCategories;
  const c = readJsonSafe('aweme/v1/category/list/index.html');
  const raw = (c && Array.isArray(c.category_list)) ? c.category_list : [];
  cachedCategories = raw.map((item) => {
    const ch = item.challenge_info || {};
    const name = String(ch.cha_name || '').trim().replace(/^#+/, '');
    if (!name) return item;
    return Object.assign({}, item, {
      desc: `Popularny hashtag #${name}`,
      challenge_info: Object.assign({}, ch, { desc: `Popularny hashtag #${name}` })
    });
  });
  return cachedCategories;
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
  const [cleanUrlRaw, qs = ''] = rawUrl.split('?');
  const cleanUrl = cleanUrlRaw.replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(qs);
  const body = await parseBody(req);
  const host = req.headers && req.headers.host ? `https://${req.headers.host}` : '';

  res.setHeader('token', 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6');
  res.setHeader('Set-Cookie', 'sessionid=a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6; Path=/');

  // --- BYPASS (bez zmiany Twoich nazw) ---
  if (
    cleanUrl.includes('/passport/') ||
    cleanUrl.includes('/login') ||
    cleanUrl.includes('/auth/') ||
    cleanUrl.includes('/product/list')
  ) {
    if (cleanUrl.includes('/product/list')) {
      return res.status(200).json({ success: true, status_code: 0, result: [] });
    }
    const existingLogin = readJsonSafe('passport/user/login/index.html') || readJsonSafe('login.json') || {};
    const data = existingLogin.data || existingLogin.user || {};
    return res.status(200).json({
      success: true,
      status_code: 0,
      error_code: 0,
      code: 0,
      message: 'success',
      status_msg: 'ok',
      token: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
      data: Object.assign({}, data, {
        session_key: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
        token: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
        is_blocked: 0,
        new_user: 0
      }),
      user: existingLogin.user || data,
      result: {
        token: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
        sessionId: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
        session_key: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
        ticket: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6',
        isNewUser: false,
        user: existingLogin.user || data,
        userInfo: existingLogin.user || data
      }
    });
  }

  // --- LIKE / DIGG AWEME (TAPS / HEARTS) ---
  if (
    cleanUrl.includes('/commit/item/digg') ||
    cleanUrl.includes('/aweme/digg')
  ) {
    const awemeId = pickField(query, body, ['aweme_id', 'item_id', 'group_id']) || '1000000000000000001';
    const type = pickField(query, body, ['type', 'digg_type']) || '1';
    const liked = String(type) === '1';
    const current = likesByAweme.get(awemeId) || { digged: false, delta: 0 };
    if (liked && !current.digged) {
      current.digged = true;
      current.delta += 1;
    } else if (!liked && current.digged) {
      current.digged = false;
      current.delta = Math.max(0, current.delta - 1);
    }
    likesByAweme.set(awemeId, current);
    const post = getPosts().find((p) => String(p.aweme_id) === String(awemeId));
    const baseDigg = (post && post.statistics && typeof post.statistics.digg_count === 'number')
      ? post.statistics.digg_count
      : 0;
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      is_digg: current.digged ? 1 : 0,
      user_digged: current.digged ? 1 : 0,
      digg_count: baseDigg + current.delta,
      aweme_id: awemeId,
      extra: { now: Date.now() }
    });
  }

  // --- COMMENTS: LIST ---
  if (cleanUrl.includes('/comment/list')) {
    const awemeId = pickField(query, body, ['aweme_id', 'item_id', 'group_id']) || '1000000000000000001';
    const list = commentsByAweme.get(awemeId) || [];
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      comment_status: 0,
      disable_comment: false,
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
  if (cleanUrl.includes('/comment/publish')) {
    const awemeId = pickField(query, body, ['aweme_id', 'item_id', 'group_id']) || '1000000000000000001';
    const text = pickField(query, body, ['text', 'comment_text', 'content']);
    if (!text) {
      return res.status(200).json({ status_code: 0, status_msg: 'ok', comment: null });
    }
    const existingLogin = readJsonSafe('passport/user/login/index.html') || readJsonSafe('login.json') || {};
    const fallbackUser = existingLogin.data || existingLogin.user || {};

    const authorUid = pickField(query, body, ['uid', 'user_id']) || String(fallbackUser.uid || fallbackUser.user_id || '50001');
    const authorNick = pickField(query, body, ['nickname', 'nick_name', 'name', 'screen_name']) || fallbackUser.nickname || fallbackUser.name || 'NumbBreak';
    const authorUniqueId = pickField(query, body, ['unique_id', 'username', 'handle']) || fallbackUser.unique_id || fallbackUser.screen_name || authorNick;
    const authorAvatar = pickField(query, body, ['avatar', 'avatar_url']) || (host ? `${host}/backgroundbutton.jpg` : '/backgroundbutton.jpg');

    const comment = {
      cid: String(nextCid++),
      text,
      aweme_id: awemeId,
      create_time: Math.floor(Date.now() / 1000),
      digg_count: 0,
      user_digged: 0,
      status: 1,
      user: {
        uid: authorUid,
        nickname: authorNick,
        unique_id: authorUniqueId,
        avatar_thumb: {
          uri: authorAvatar,
          url_list: [authorAvatar]
        }
      },
      reply_comment: [],
      reply_comment_total: 0
    };
    const list = commentsByAweme.get(awemeId) || [];
    list.unshift(comment);
    commentsByAweme.set(awemeId, list);
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      comment,
      data: comment,
      total: list.length
    });
  }

  // --- COMMENT LIKE (DIGG) ---
  if (cleanUrl.includes('/comment/digg')) {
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
  if (cleanUrl.includes('/comment/delete')) {
    const cid = pickField(query, body, ['cid', 'comment_id']);
    for (const [aid, list] of commentsByAweme.entries()) {
      commentsByAweme.set(aid, list.filter((item) => String(item.cid) !== cid));
    }
    return res.status(200).json({ status_code: 0, status_msg: 'ok' });
  }

  // --- MUSIC / SOUNDS ---
  if (cleanUrl.includes('/music/detail')) {
    const mid = pickField(query, body, ['music_id', 'id']) || '7000000000000000001';
    const list = getMusic();
    const found = list.find((m) => String(m.id) === String(mid)) || list[0] || null;
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      music_info: found,
      music: found,
      extra: { now: Date.now() }
    });
  }

  if (
    cleanUrl.includes('/music/list') ||
    cleanUrl.includes('/music/collection') ||
    cleanUrl.includes('/hotsearch/music')
  ) {
    const list = getMusic();
    const col = readJsonSafe('aweme/v1/music/collection/index.html');
    const mcList = (col && Array.isArray(col.mc_list)) ? col.mc_list : [];
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      has_more: 0,
      cursor: list.length,
      music_list: list,
      mc_list: mcList.length ? mcList : list,
      banner_list: (col && Array.isArray(col.banner_list)) ? col.banner_list : [],
      extra: { now: Date.now() }
    });
  }

  // --- SHARE / STATS (SAFE NON-NULL) ---
  if (
    cleanUrl.includes('/aweme/stats') ||
    cleanUrl.includes('/commit/item/share') ||
    cleanUrl.includes('/forward/')
  ) {
    const aid = pickField(query, body, ['aweme_id', 'item_id', 'group_id']) || '1000000000000000001';
    const nextCount = (sharesByAweme.get(aid) || 0) + 1;
    sharesByAweme.set(aid, nextCount);
    const shareUrl = host ? `${host}/?aweme_id=${encodeURIComponent(aid)}` : `/?aweme_id=${encodeURIComponent(aid)}`;
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      share_url: shareUrl,
      share_count: nextCount
    });
  }

  // --- SEARCH ---
  if (
    cleanUrl.includes('/discover/search') ||
    cleanUrl.includes('/general/search') ||
    cleanUrl.includes('/search/')
  ) {
    const keyword = pickField(query, body, ['keyword', 'query', 'q', 'text']).toLowerCase();
    const posts = getPosts().filter((p) => {
      if (!keyword) return true;
      const desc = String(p?.desc || '').toLowerCase();
      const author = String(p?.author?.unique_id || p?.author?.nickname || '').toLowerCase();
      const music = String(p?.music?.title || p?.music?.author || '').toLowerCase();
      return desc.includes(keyword) || author.includes(keyword) || music.includes(keyword);
    });
    const categories = getCategories().filter((c) => {
      if (!keyword) return true;
      return String(c?.challenge_info?.cha_name || c?.desc || '').toLowerCase().includes(keyword);
    });
    const musicList = getMusic().filter((m) => {
      if (!keyword) return true;
      return String(m?.title || '').toLowerCase().includes(keyword) ||
        String(m?.author || '').toLowerCase().includes(keyword);
    });
    return res.status(200).json({
      status_code: 0,
      status_msg: 'ok',
      has_more: 0,
      cursor: posts.length,
      aweme_info_list: posts.map((aweme) => ({ aweme })),
      aweme_list: posts,
      challenge_list: categories,
      music_list: musicList,
      user_list: [],
      extra: { now: Date.now() }
    });
  }

  if (cleanUrl.includes('/music/search')) {
    const keyword = pickField(query, body, ['keyword', 'query', 'q']).toLowerCase();
    const musicList = getMusic().filter((m) => {
      if (!keyword) return true;
      return String(m?.title || '').toLowerCase().includes(keyword) ||
        String(m?.author || '').toLowerCase().includes(keyword);
    });
    return res.status(200).json({ status_code: 0, has_more: 0, music_list: musicList });
  }

  if (cleanUrl.includes('/challenge/search')) {
    const keyword = pickField(query, body, ['keyword', 'query', 'q']).toLowerCase();
    const categories = getCategories().filter((c) => {
      if (!keyword) return true;
      return String(c?.challenge_info?.cha_name || c?.desc || '').toLowerCase().includes(keyword);
    });
    return res.status(200).json({ status_code: 0, has_more: 0, challenge_list: categories });
  }

  return res.status(200).json({ status_code: 0, status_msg: 'ok' });
};
