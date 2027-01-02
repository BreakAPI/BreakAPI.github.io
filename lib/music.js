'use strict';

const sourceList = require('../music-data/catalog.json');
const sourceCollections = require('../music-data/collections.json');
const favoritesByUser = new Map();
const fallbackOrigin = 'https://breakapi.github.io';

const listKeys = ['music_list', 'musicList', 'musics', 'songs', 'sounds'];
const collectionKeys = ['mc_list', 'collection_list', 'category_list', 'categories', 'collections'];

function pick(query, body, keys) {
  for (const key of keys) {
    const value = query.get(key) ?? body[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return '';
}
function number(value, fallback, min, max) {
  if (!/^\d+$/.test(value)) return fallback;
  return Math.min(max, Math.max(min, Number(value)));
}
function asset(origin, rel) {
  const local = '/' + String(rel || '').replace(/^https?:\/\/[^/]+\/?/i, '').replace(/^\/+/, '');
  const url = new URL(local, origin).href;
  return { uri: url, url_list: [url] };
}
function relFrom(value) {
  return value?.url_list?.[0] || value?.uri || '';
}
function normalize(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').trim();
}
function aliases(keys, value) {
  return Object.fromEntries(keys.map(key => [key, value]));
}
function wrap(payload, now = Date.now()) {
  const data = { ...payload };
  return { status_code: 0, status_msg: 'ok', code: 0, success: true, ...payload, data, result: data, extra: { now } };
}
function error(message) {
  return { status_code: 1, code: 1, status_msg: message, message, success: false };
}
function favoritesFor(query, body, headers) {
  // This matches the existing demo API's in-memory state, not a durable account database.
  const key = pick(query, body, ['uid', 'user_id', 'userId']) || String(headers?.['x-user-id'] || 'demo');
  if (!favoritesByUser.has(key)) favoritesByUser.set(key, new Set());
  return favoritesByUser.get(key);
}
function catalog(origin, favorites) {
  return sourceList.map(m => {
    const id = m.id_str || String(m.id);
    const play = asset(origin, relFrom(m.play_url));
    const cover = asset(origin, relFrom(m.cover_thumb));
    return {
      ...m, id_str: id, mid: id, music_id: id, musicId: id,
      name: m.title, artist: m.author, author_name: m.author,
      play_url: play, play_addr: play, audio_url: play.url_list[0],
      preview_url: play.url_list[0], sound_url: play.url_list[0],
      cover_thumb: cover, cover_medium: cover, cover_large: cover, cover_hd: cover,
      cover_url: cover.url_list[0], is_del_video: false,
      collect_stat: favorites.has(id) ? 1 : 0,
      is_favorite: favorites.has(id), is_collected: favorites.has(id)
    };
  });
}
function belongs(m, id) {
  return !m.is_demo && (m.collection_ids || [m.collection_id]).map(String).includes(String(id));
}
function collections(origin, tracks) {
  return sourceCollections.map(c => {
    const id = c.id_str || String(c.id);
    const cover = asset(origin, relFrom(c.cover));
    const icon = asset(origin, relFrom(c.icon || c.cover));
    const matches = tracks.filter(m => belongs(m, id));
    return {
      ...c, id_str: id, mc_id: id, collection_id: id, category_id: id,
      cover, icon, aweme_cover: cover, cover_url: cover.url_list[0], icon_url: icon.url_list[0],
      music_count: matches.length, count: matches.length
    };
  });
}
function handleMusic(req, cleanUrl, query, body, origin = fallbackOrigin) {
  const path = cleanUrl.toLowerCase().replace(/\/index\.html$/, '').replace(/\/+$/, '');
  // Recognize only music-specific APIs; leave general search/feed/category untouched.
  if (!/(?:^|\/)(?:music|musics|sound|sounds)(?:\/|$)/.test(path)) return null;
  if (!/^\/(?:aweme\/v1|rest\/v[12]|api(?:\/v[12])?)\//.test(path)) return null;
  const set = favoritesFor(query, body, req.headers);
  const tracks = catalog(origin, set);
  const groups = collections(origin, tracks);
  const requestedId = pick(query, body, ['music_id', 'musicId', 'mid', 'sound_id', 'id']);
  const findTrack = id => tracks.find(m => m.id_str === id);
  const favoritePath = /\/(?:favorite|favorites|favourite|favourites|favourite_music|favorite_music|collect|collected|user_favorite|user_favorites)(?:\/|$)/.test(path) || /\/commit\/music\/collect$/.test(path) || /\/music\/user\/list$/.test(path);
  const favoriteMutation = favoritePath && ( /\/(?:add|remove|delete|uncollect|cancel|toggle|commit)$/.test(path) || /\/commit\/music\/collect$/.test(path) || (requestedId && /\/(?:collect|favorite|favorites|favourite)$/.test(path)) );
  if (favoriteMutation) {
    if (!findTrack(requestedId)) return error('music_not_found');
    const action = pick(query, body, ['type', 'collect_type', 'action', 'favorite', 'collect_stat']);
    const remove = /\/(?:remove|delete|uncollect|cancel)$/.test(path) || /^(?:0|2|false|remove|delete|cancel|uncollect)$/.test(action);
    if (remove || (/\/toggle$/.test(path) && set.has(requestedId))) set.delete(requestedId);
    else set.add(requestedId);
    return wrap({ music_id: requestedId, collect_stat: set.has(requestedId) ? 1 : 0, is_favorite: set.has(requestedId), is_collected: set.has(requestedId) });
  }
  if (/\/detail(?:\/[^/]+)?$/.test(path) && !/\/collection\/detail$/.test(path)) {
    const pathId = path.match(/\/detail\/([^/]+)$/)?.[1];
    const found = findTrack(requestedId || pathId || '10001');
    if (!found) return error('music_not_found');
    return wrap({ music_info: found, music: found, sound: found });
  }
  const categoryId = pick(query, body, ['mc_id', 'collection_id', 'collectionId', 'category_id', 'categoryId', 'playlist_id', 'playlistId', 'cid', 'category', 'collection']);
  const pathGroup = path.match(/\/music\/list\/([^/]+)$/)?.[1] || path.match(/\/(?:categories|category|collections|collection|playlist)\/([^/]+)(?:\/music|\/list)?$/)?.[1];
  const groupId = categoryId || (pathGroup && !['list','detail','music','index','music_list','songs','sounds','items'].includes(pathGroup) ? pathGroup : '') ||
    (/\/(?:collection|category)\/detail$/.test(path) ? requestedId : '');
  const keyword = normalize(pick(query, body, ['keyword', 'query', 'q', 'text', 'search', 'search_key', 'searchKeyword']));
  let filtered = tracks;
  if (favoritePath) filtered = filtered.filter(m => set.has(m.id_str));
  if (groupId && !['popular', 'all', '0'].includes(groupId)) {
    const group = groups.find(c => c.id_str === groupId || normalize(c.name) === normalize(groupId) || c.slug === groupId);
    filtered = group ? filtered.filter(m => belongs(m, group.id_str)) : [];
  }
  if (keyword) filtered = filtered.filter(m => normalize(m.title + ' ' + m.author).includes(keyword));
  const offset = number(pick(query, body, ['cursor','offset','start']), 0, 0, 1000000);
  const count = number(pick(query, body, ['count','limit','page_size','pageSize']), 20, 1, 100);
  const page = filtered.slice(offset, offset + count);
  const cursor = offset + page.length;
  const selectedGroup = groups.find(c => c.id_str === groupId || normalize(c.name) === normalize(groupId) || c.slug === groupId);
  const isCollection = /\/music\/(?:collection(?:\/list)?|categories|category\/list)$/.test(path) && !groupId;
  if (isCollection) return wrap({ ...aliases(collectionKeys, groups), cursor: groups.length, has_more: false, hasMore: false });
  if (/\/recommend\/music$/.test(path)) return wrap({ music_list: page.map(m => ({music_info:m,user_name:'BreakAPI',user_schema:''})), cursor, has_more: Number(cursor < filtered.length) });
  const banners = groups.filter(c => ['1','2'].includes(c.id_str)).map(c => ({ bid: c.id_str, title: c.title, cover: c.cover, collection_id: c.id_str }));
  return wrap({
    ...aliases(listKeys, page),
    ...aliases(collectionKeys, favoritePath ? [] : groups),
    banner_list: banners,
    total: filtered.length,
    mc_info: selectedGroup || groups[0],
    category_count: groups.length,
    cursor,
    has_more: Number(cursor < filtered.length),
    hasMore: cursor < filtered.length
  });
}

module.exports = { handleMusic, fallbackOrigin };
