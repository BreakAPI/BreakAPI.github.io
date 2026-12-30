import fs from 'fs';
import path from 'path';

const STORE_FILE = '/tmp/breakapi_store.json';

function loadStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      return JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'));
    }
  } catch (_) {}
  return { comments: {}, shares: {} };
}

function saveStore(store) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(store), 'utf-8');
  } catch (_) {}
}

function readJsonSafe(relPath) {
  try {
    const full = path.join(process.cwd(), relPath);
    if (fs.existsSync(full)) {
      return JSON.parse(fs.readFileSync(full, 'utf-8'));
    }
  } catch (_) {}
  return null;
}

function parseBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object') {
      return resolve(req.body);
    }
    let raw = '';
    req.on('data', (chunk) => { raw += chunk.toString('utf-8'); });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        const params = new URLSearchParams(raw);
        const obj = {};
        for (const [k, v] of params.entries()) obj[k] = v;
        resolve(obj);
      }
    });
    req.on('error', () => resolve({}));
  });
}

function defaultComments(awemeId) {
  return [
    {
      cid: `c_${awemeId}_1`,
      text: "Klasyk z breakapi! 🔥",
      aweme_id: String(awemeId),
      create_time: 1530000000,
      digg_count: 12,
      user_digged: 0,
      status: 1,
      user: {
        uid: "50001",
        nickname: "_skrudliq_",
        unique_id: "_skrudliq_",
        avatar_thumb: {
          uri: "avatar1",
          url_list: ["https://breakapi.github.io/avatars/avatar_1.jpg"]
        }
      }
    }
  ];
}

export default async function handler(req, res) {
  const rawUrl = req.url || "";
  const parsedUrl = new URL(rawUrl, "https://breakapi.github.io");
  const cleanUrl = parsedUrl.pathname;
  const query = parsedUrl.searchParams;
  const method = (req.method || "GET").toUpperCase();

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');

  if (method === 'OPTIONS') {
    return res.status(200).end();
  }

  const body = await parseBody(req);

  // 1. Passport / login bypass (byte / byte -> byteapi)
  if (cleanUrl.startsWith('/passport/')) {
    const loginName = String(body.username || body.email || body.login || query.get('username') || 'byte');
    const loginUser = {
      user_id: 50001,
      user_id_str: "50001",
      uid: "50001",
      sec_uid: "MS4wLjABAAAAbyteapi50001",
      name: "NumbBreak",
      nick_name: "NumbBreak",
      nickname: "NumbBreak",
      screen_name: "NumbBreak",
      unique_id: "numbbreak",
      email: "byte@musical.ly",
      avatar_url: "https://breakapi.github.io/backgroundbutton.jpg",
      session_key: "numbbreak_session_key_2026",
      token: "numbbreak_token_2026",
      new_user: 0,
      verified: 1,
      is_verified: 1,
      custom_verify: "Verified User",
      verification_type: 1,
      following_count: 15,
      follower_count: 21000,
      is_blocked: 0,
      is_silenced: 0
    };

    res.setHeader('token', 'byteapi_token_2026');
    res.setHeader('Set-Cookie', [
      'sessionid=byteapi_session_key_2026; Path=/; HttpOnly',
      'sid_tt=byteapi_session_key_2026; Path=/',
      'uid_tt=50001; Path=/'
    ]);

    return res.status(200).json({
      message: "success",
      status_code: 0,
      error_code: 0,
      data: loginUser,
      result: {
        token: "numbbreak_token_2026",
        sessionId: "byteapi_session_key_2026",
        session_key: "numbbreak_session_key_2026",
        userId: 50001,
        user: loginUser,
        login_name: loginName
      }
    });
  }

  const feedData = readJsonSafe('aweme/v1/feed/index.html') || { aweme_list: [] };
  const allPosts = Array.isArray(feedData.aweme_list) ? feedData.aweme_list : [];

  const usersByUid = new Map();
  const usersByHandle = new Map();
  for (const aw of allPosts) {
    const au = aw?.author || {};
    const uid = String(au.uid ?? au.user_id ?? '');
    const handle = String(au.unique_id ?? '').toLowerCase();
    if (uid && !usersByUid.has(uid)) usersByUid.set(uid, au);
    if (handle && !usersByHandle.has(handle)) usersByHandle.set(handle, au);
  }

  function resolveAuthor() {
    const targetUid = String(
      query.get('user_id') || query.get('sec_user_id') || query.get('to_user_id') || ''
    );
    const targetHandle = String(
      query.get('unique_id') || query.get('username') || ''
    ).toLowerCase();

    if (targetUid && usersByUid.has(targetUid)) return usersByUid.get(targetUid);
    if (targetHandle && usersByHandle.has(targetHandle)) return usersByHandle.get(targetHandle);
    return null;
  }

  // 2. Profile endpoint (returns real creator, not breakapi)
  if (
    cleanUrl.includes('/aweme/v1/user/profile/other') ||
    cleanUrl.includes('/aweme/v1/user/profile') ||
    cleanUrl.includes('/aweme/v1/user')
  ) {
    const isSelf = cleanUrl.includes('/profile/self');
    const author = isSelf
      ? {
          uid: "50001",
          user_id: "50001",
          sec_uid: "MS4wLjABAAAAbyteapi50001",
          unique_id: "numbbreak",
          nickname: "NumbBreak",
          signature: "NumbBreak!’s main account! Give it a follow. :)\nLive with passion, live break.ly",
          avatar_thumb: { uri: "avatar_byte", url_list: ["https://breakapi.github.io/backgroundbutton.jpg"] }
        }
      : (resolveAuthor() || allPosts[0]?.author || {
          uid: "50001",
          unique_id: "_skrudliq_",
          nickname: "_skrudliq_"
        });

    const uid = String(author.uid ?? author.user_id ?? '');
    const handle = String(author.unique_id ?? '').toLowerCase();
    const userPosts = allPosts.filter((it) => {
      const au = it?.author || {};
      return String(au.uid ?? au.user_id ?? '') === uid ||
        (handle && String(au.unique_id ?? '').toLowerCase() === handle);
    });

    const normalizedUser = {
      ...author,
      uid,
      user_id: uid,
      sec_uid: author.sec_uid || uid,
      aweme_count: userPosts.length
    };

    return res.status(200).json({
      status_code: 0,
      user: normalizedUser,
      user_info: normalizedUser,
      extra: { now: Date.now(), logid: 'breakapi_user_profile' }
    });
  }

  // 3. Posts filtered by profile
  if (cleanUrl.includes('/aweme/v1/aweme/post')) {
    const targetUid = String(query.get('user_id') || query.get('sec_user_id') || '');
    const targetHandle = String(query.get('unique_id') || '').toLowerCase();

    const filtered = (targetUid || targetHandle)
      ? allPosts.filter((it) => {
          const au = it?.author || {};
          const uid = String(au.uid ?? au.user_id ?? '');
          const handle = String(au.unique_id ?? '').toLowerCase();
          if (targetHandle && handle === targetHandle) return true;
          if (targetUid && uid === targetUid) return true;
          return false;
        })
      : allPosts;

    return res.status(200).json({
      status_code: 0,
      has_more: 0,
      max_cursor: 0,
      min_cursor: 0,
      aweme_list: filtered,
      extra: { now: Date.now(), logid: 'breakapi_user_posts' }
    });
  }

  // 4. Discover / banners (2 banners: Featured + NumbBreak Rules)
  if (cleanUrl.includes('/aweme/v1/find') || cleanUrl.includes('/aweme/v1/category/list')) {
    const data = readJsonSafe('aweme/v1/find/index.html') || {};
    data.banner = [
      {
        bid: "1001",
        title: "Featured Banner",
        schema: "aweme://challenge/detail/9001",
        banner_url: { uri: "banner1", url_list: ["https://breakapi.github.io/banner.jpg"] }
      },
      {
        bid: "1002",
        title: "NumbBreak Rules",
        schema: "https://github.com/NumbBreak/NumbBreak",
        banner_url: { uri: "banner2", url_list: ["https://breakapi.github.io/banner2.jpg"] }
      }
    ];
    return res.status(200).json(data);
  }

  // 5. Comments
  if (cleanUrl.includes('/aweme/v1/comment/list')) {
    const awemeId = String(query.get('aweme_id') || '1');
    const store = loadStore();
    const list = store.comments[awemeId] || defaultComments(awemeId);
    return res.status(200).json({
      status_code: 0,
      comments: list,
      total: list.length,
      has_more: 0
    });
  }

  if (cleanUrl.includes('/aweme/v1/comment/publish')) {
    const awemeId = String(query.get('aweme_id') || body.aweme_id || '1');
    const text = String(body.text || query.get('text') || '').trim() || 'Super!';
    const store = loadStore();
    const list = store.comments[awemeId] || defaultComments(awemeId);
    const comment = {
      cid: `c_${Date.now()}`,
      text,
      aweme_id: awemeId,
      create_time: Math.floor(Date.now() / 1000),
      digg_count: 0,
      user_digged: 0,
      status: 1,
      user: {
        uid: "50001",
        nickname: "NumbBreak",
        unique_id: "numbbreak",
        avatar_thumb: {
          uri: "avatar_byte",
          url_list: ["https://breakapi.github.io/backgroundbutton.jpg"]
        }
      }
    };
    list.unshift(comment);
    store.comments[awemeId] = list;
    saveStore(store);
    return res.status(200).json({ status_code: 0, comment });
  }

  // 6. Music lists
  if (
    cleanUrl.includes('/rest/v2/music/list') ||
    cleanUrl.includes('/aweme/v1/music/list') ||
    cleanUrl.includes('/aweme/v1/hotsearch/music/billboard')
  ) {
    const data = readJsonSafe('aweme/v1/music/list/index.html') || { music_list: [] };
    return res.status(200).json(data);
  }

  if (cleanUrl.includes('/product/list')) {
    return res.status(200).json({ success: true, result: [] });
  }

  
  if (
    cleanUrl.includes('/aweme/v1/challenge/aweme') ||
    cleanUrl.includes('/aweme/v1/search/item') ||
    cleanUrl.includes('/aweme/v1/discover/search') ||
    cleanUrl.includes('/aweme/v1/general/search')
  ) {
    const rawTag = String(
      query.get('keyword') ||
      query.get('ch_name') ||
      query.get('tag') ||
      query.get('q') ||
      query.get('query') ||
      query.get('search_keyword') ||
      body.keyword ||
      body.ch_name ||
      body.tag ||
      ''
    ).trim().toLowerCase().replace(/^#/, '');

    const freshFeed = readJsonSafe('aweme/v1/feed/index.html') || feedData || { aweme_list: [] };
    const allPosts = Array.isArray(freshFeed.aweme_list) ? freshFeed.aweme_list : [];

    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tagRegex = rawTag
      ? new RegExp(`(^|[^a-z0-9_])#${escapeRegex(rawTag)}(?=$|[^a-z0-9_])`, 'i')
      : null;

    let matched = tagRegex
      ? allPosts.filter((it) => tagRegex.test(String(it?.desc || '')))
      : [];
    if (rawTag === 'fyp') {
      const extraIds = ['11', '12', '13', '14', '15'];
      const seen = new Set(matched.map((it) => String(it?.aweme_id || '')));
      for (const id of extraIds) {
        const found = allPosts.find((it) => String(it?.aweme_id || '') === id);
        if (found && !seen.has(id)) {
          matched.push(found);
          seen.add(id);
        }
      }
    }

    return res.status(200).json({
      status_code: 0,
      has_more: 0,
      cursor: 0,
      aweme_list: matched,
      data: matched.map((aweme_info) => ({ type: 1, aweme_info })),
      extra: { now: Date.now(), logid: 'breakapi_hashtag_search' }
    });
  }

  if (
    cleanUrl.includes('/aweme/v1/category/list') ||
    cleanUrl.includes('/aweme/v1/find')
  ) {
    const findData = readJsonSafe('aweme/v1/find/index.html') || { category_list: [] };
    const listKey = Array.isArray(findData.category_list) ? 'category_list' : null;
    if (listKey) {
      const onlyMusically = findData[listKey].filter((item) => {
        const ch = item?.challenge_info || item || {};
        const name = String(ch.cha_name || ch.title || '').toLowerCase().replace(/^#/, '');
        return name === 'musically';
      });
      return res.status(200).json({
        ...findData,
        [listKey]: onlyMusically.length ? onlyMusically : findData[listKey].slice(0, 1)
      });
    }
    return res.status(200).json(findData);
  }

  return res.status(200).json({
    status_code: 0,
    message: "success",
    extra: { now: Date.now(), logid: 'breakapi_ok' }
  });
}
