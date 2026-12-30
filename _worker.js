/*
 * MetroWave PWA - Cloudflare Pages worker (advanced mode)
 * Port of MetroWave, GPL-3.0. See LICENSE.
 *
 * Browsers cannot call the music services directly (CORS), so this file relays a fixed set of
 * requests. It is not a general proxy: every route only reaches the hosts listed below, and only
 * pages of this same site or of the sites in ORIGINS may use it. Nothing is logged or stored.
 */

const SC_API = 'https://api-v2.soundcloud.com';
const SC_ACCOUNT_API = 'https://api.soundcloud.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

const SC_PATHS = [
  /^resolve$/,
  /^mixed-selections$/,
  /^search(\/(tracks|users|albums|playlists|queries))?$/,
  /^tracks$/,
  /^tracks\/\d+\/(related|comments)$/,
  /^users\/\d+\/(tracks|albums|playlists|playlists\/liked_and_owned|track_likes|followings)$/,
  /^playlists\/\d+$/,
  /^media\/[A-Za-z0-9:%_\-/]+$/,
  /^me$/,
];
const YT_ENDPOINTS = new Set(['search', 'browse', 'next', 'music/get_search_suggestions']);
const IMAGE_HOSTS = ['sndcdn.com', 'ytimg.com', 'googleusercontent.com', 'ggpht.com', 'scdn.co', 'spotifycdn.com'];
const MEDIA_HOSTS = ['sndcdn.com', 'soundcloud.cloud', 'googlevideo.com'];
const YT_STREAM_CLIENTS = [
  {
    clientName: 'VISIONOS',
    clientVersion: '1.02',
    clientId: '101',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    extra: { deviceMake: 'Apple', deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471' },
  },
  {
    clientName: 'IOS',
    clientVersion: '20.11.6',
    clientId: '5',
    userAgent: 'com.google.ios.youtube/20.11.6 (iPhone10,4; U; CPU iOS 16_7_7 like Mac OS X)',
    extra: { deviceMake: 'Apple', deviceModel: 'iPhone10,4', osName: 'iOS', osVersion: '16.7.7.20H330' },
  },
  {
    clientName: 'ANDROID_VR',
    clientVersion: '1.65.10',
    clientId: '28',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    extra: { deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' },
  },
  {
    clientName: 'TVHTML5_SIMPLY',
    clientVersion: '1.0',
    clientId: '74',
    userAgent: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
    extra: {},
  },
  {
    clientName: 'WEB_EMBEDDED_PLAYER',
    clientVersion: '1.20260206.01.00',
    clientId: '56',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    extra: {},
  },
];
const TOKEN = /^[A-Za-z0-9._~+/=-]{16,4096}$/;

/** Other sites that may use this server, such as the copy in /pwa on the MetroWave website. */
const ORIGINS = ['https://metrowave.enlvis.xyz', 'https://metrowave-app.github.io'];

const onHost = (host, list) => list.some((h) => host === h || host.endsWith('.' + h));

function json(data, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge ? `private, max-age=${maxAge}` : 'no-store',
    },
  });
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

/** Only pages of this deployment and the sites in ORIGINS may use the relay. */
function allowed(request, url) {
  if (ORIGINS.includes(request.headers.get('origin'))) return true;
  try {
    const referer = request.headers.get('referer');
    if (referer && ORIGINS.includes(new URL(referer).origin)) return true;
  } catch {}
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite) return fetchSite === 'same-origin';
  const from = request.headers.get('origin') || request.headers.get('referer');
  try {
    return !!from && new URL(from).host === url.host;
  } catch {
    return false;
  }
}

/* ---------- SoundCloud ---------- */

let clientIdPromise = null;

async function findClientId() {
  const home = await fetch('https://soundcloud.com/', { headers: { 'user-agent': UA } });
  if (!home.ok) throw new Error(`SoundCloud HTTP ${home.status}`);
  const html = await home.text();
  const scripts = [
    ...new Set(
      [...html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["'](https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js)["']/g)].map((m) => m[1]),
    ),
  ];
  for (const script of scripts.reverse()) {
    const response = await fetch(script, { headers: { 'user-agent': UA } });
    if (!response.ok) continue;
    const key = (await response.text()).match(/\bclient_id["']?\s*:\s*["']([a-zA-Z0-9]{32})["']/);
    if (key) return key[1];
  }
  throw new Error('SoundCloud web client identifier unavailable');
}

function clientId(renew = false) {
  if (!clientIdPromise || renew) {
    clientIdPromise = findClientId();
    clientIdPromise.catch(() => (clientIdPromise = null));
  }
  return clientIdPromise;
}

async function soundCloud(request, path, params) {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!SC_PATHS.some((p) => p.test(path)) || path.includes('..')) return json({ error: 'path' }, 404);
  const token = request.headers.get('x-sc-token');
  const headers = { 'user-agent': UA, accept: 'application/json', referer: 'https://soundcloud.com/' };
  if (token && TOKEN.test(token)) headers.authorization = `OAuth ${token}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const target = new URL(`${SC_API}/${path}`);
    for (const [k, v] of params) if (k !== 'client_id' && k !== 'oauth_token') target.searchParams.append(k, v);
    target.searchParams.set('client_id', await clientId(attempt > 0));
    const response = await fetch(target, { headers });
    if (response.status === 401 && attempt === 0) continue;
    return new Response(response.body, {
      status: response.status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}

async function soundCloudWrite(request, kind, id) {
  const token = request.headers.get('x-sc-token') || '';
  if (!TOKEN.test(token) || !/^\d+$/.test(id)) return json({ error: 'token' }, 401);
  if (request.method !== 'POST' && request.method !== 'DELETE') return json({ error: 'method' }, 405);
  const target =
    kind === 'like'
      ? `${SC_ACCOUNT_API}/likes/tracks/soundcloud:tracks:${id}`
      : `${SC_API}/me/followings/${id}?client_id=${await clientId()}`;
  const response = await fetch(target, {
    method: request.method,
    headers: { authorization: `OAuth ${token}`, accept: 'application/json', 'user-agent': UA, referer: 'https://soundcloud.com/' },
  });
  return json({ ok: response.ok }, response.ok ? 200 : response.status);
}

async function expandShortLink(value) {
  let current = httpsUrl(value);
  for (let i = 0; i < 4 && current; i++) {
    if (current.host !== 'on.soundcloud.com') break;
    const response = await fetch(current, { redirect: 'manual', headers: { 'user-agent': UA } });
    const location = response.headers.get('location');
    if (!location) return json({ error: 'link' }, 404);
    current = httpsUrl(new URL(location, current).toString());
  }
  if (!current || !onHost(current.host, ['soundcloud.com'])) return json({ error: 'link' }, 404);
  return json({ url: `https://soundcloud.com${current.pathname}` });
}

/* ---------- YouTube Music (catalogue + InnerTube stream resolution) ---------- */

let visitorPromise = null;
async function fetchYouTubeVisitor() {
  try {
    const response = await fetch('https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': YT_STREAM_CLIENTS[0].userAgent,
        'x-youtube-client-name': YT_STREAM_CLIENTS[0].clientId,
        'x-youtube-client-version': YT_STREAM_CLIENTS[0].clientVersion,
      },
      body: JSON.stringify({ context: { client: { clientName: 'VISIONOS', clientVersion: '1.02', hl: 'en', gl: 'US', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471' } } }),
    });
    const data = await response.json().catch(() => null);
    if (data?.responseContext?.visitorData) return data.responseContext.visitorData;
  } catch {}
  try {
    const home = await fetch('https://music.youtube.com/', { headers: { 'user-agent': UA, 'accept-language': 'en' } });
    const html = await home.text();
    const match = html.match(/"visitorData":"([^"]+)"/);
    if (match) return match[1].replace(/\\u0026/g, '&');
  } catch {}
  return '';
}
function youTubeVisitor(refresh = false) {
  if (refresh) visitorPromise = null;
  if (!visitorPromise) {
    visitorPromise = fetchYouTubeVisitor();
    visitorPromise.then((value) => {
      if (!value) visitorPromise = null;
    });
  }
  return visitorPromise;
}

function pickAudioFormat(streamingData, quality) {
  const formats = [...(streamingData?.adaptiveFormats || []), ...(streamingData?.formats || [])].filter(
    (format) => format?.url && /^audio\//.test(format.mimeType || '') && !format.signatureCipher && !format.cipher,
  );
  if (!formats.length) return null;
  const mp4 = formats.filter((format) => /mp4|mp4a|aac/i.test(format.mimeType));
  const pool = mp4.length ? mp4 : formats;
  pool.sort((a, b) => (quality === 'LOW' ? (a.bitrate || 0) - (b.bitrate || 0) : (b.bitrate || 0) - (a.bitrate || 0)));
  return pool[0];
}

async function youTubePlayer(videoId, client, lang, country, visitor) {
  const payload = {
    context: {
      client: { clientName: client.clientName, clientVersion: client.clientVersion, hl: lang, gl: country, ...(visitor ? { visitorData: visitor } : {}), ...client.extra },
    },
    videoId,
    contentCheckOk: true,
    racyCheckOk: true,
  };
  const headers = {
    'content-type': 'application/json',
    'user-agent': client.userAgent,
    'x-youtube-client-name': client.clientId,
    'x-youtube-client-version': client.clientVersion,
    ...(visitor ? { 'x-goog-visitor-id': visitor } : {}),
  };
  const host = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
  let last = { client: client.clientName, status: 0, reason: 'unreachable' };
  try {
    const response = await fetch(host, { method: 'POST', headers, body: JSON.stringify(payload) });
    if (!response.ok) return { data: null, attempt: { client: client.clientName, status: response.status, reason: `HTTP ${response.status}` } };
    const data = await response.json().catch(() => null);
    if (!data) return { data: null, attempt: { client: client.clientName, status: response.status, reason: 'invalid json' } };
    return { data, attempt: { client: client.clientName, status: response.status, playability: data.playabilityStatus?.status || null, reason: data.playabilityStatus?.reason || null } };
  } catch (error) {
    return { data: null, attempt: { client: client.clientName, status: 0, reason: error?.message || 'fetch failed' } };
  }
}

async function youTubeStream(request, params) {
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method' }, 405);
  const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
  const videoId = body.videoId || params.get('id') || '';
  if (!/^[\w-]{11}$/.test(videoId)) return json({ error: 'id' }, 400);
  const lang = /^[a-z]{2}(-[A-Z]{2})?$/.test(body.hl || params.get('hl') || '') ? body.hl || params.get('hl') : 'en';
  const country = /^[A-Z]{2}$/.test(body.gl || params.get('gl') || '') ? body.gl || params.get('gl') : request.cf?.country || 'US';
  const quality = body.quality || params.get('quality') || 'AUTO';
  const attempts = [];
  for (let round = 0; round < 2; round++) {
    const visitor = await youTubeVisitor(round > 0);
    for (const client of YT_STREAM_CLIENTS) {
      const { data, attempt } = await youTubePlayer(videoId, client, lang, country, visitor);
      attempts.push({ ...attempt, visitor: !!visitor, round });
      if (data?.playabilityStatus?.status && data.playabilityStatus.status !== 'OK') continue;
      const format = pickAudioFormat(data?.streamingData, quality);
      if (!format?.url?.startsWith('https://')) continue;
      return json({
        url: format.url,
        mime: format.mimeType.split(';')[0],
        itag: format.itag,
        kbps: Math.round((format.bitrate || 0) / 1000),
        duration: Number(data.videoDetails?.lengthSeconds) || null,
        client: client.clientName,
      });
    }
  }
  return json({ error: 'stream', attempts }, 502);
}

async function youTube(request, endpoint, params) {
  if (request.method !== 'POST' || !YT_ENDPOINTS.has(endpoint)) return json({ error: 'path' }, 404);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'body' }, 400);
  const lang = /^[a-z]{2}(-[A-Z]{2})?$/.test(body.hl || '') ? body.hl : 'en';
  const country = /^[A-Z]{2}$/.test(body.gl || '') ? body.gl : request.cf?.country || 'US';
  delete body.hl;
  delete body.gl;
  const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10).replaceAll('-', '');
  const clientVersion = `1.${day}.01.00`;
  const target = new URL(`https://music.youtube.com/youtubei/v1/${endpoint}`);
  target.searchParams.set('prettyPrint', 'false');
  for (const key of ['ctoken', 'continuation', 'type']) if (params.has(key)) target.searchParams.set(key, params.get(key));
  const response = await fetch(target, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://music.youtube.com',
      referer: 'https://music.youtube.com/',
      'user-agent': UA,
      'x-youtube-client-name': '67',
      'x-youtube-client-version': clientVersion,
    },
    body: JSON.stringify({ ...body, context: { client: { clientName: 'WEB_REMIX', clientVersion, hl: lang, gl: country }, user: {} } }),
  });
  return new Response(response.body, {
    status: response.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/* ---------- Spotify public links ---------- */

async function spotify(params) {
  const type = params.get('type');
  const id = params.get('id') || '';
  if (!['track', 'playlist', 'album'].includes(type) || !/^[A-Za-z0-9]{22}$/.test(id)) return json({ error: 'link' }, 400);
  const response = await fetch(`https://open.spotify.com/embed/${type}/${id}`, { headers: { 'user-agent': UA } });
  if (!response.ok) return json({ error: 'spotify' }, response.status);
  const data = (await response.text()).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const entity = data && JSON.parse(data[1])?.props?.pageProps?.state?.data?.entity;
  if (!entity) return json({ error: 'spotify' }, 502);
  const image = entity.coverArt?.sources?.at(-1)?.url || entity.visualIdentity?.image?.at(-1)?.url || null;
  const tracks =
    type === 'track'
      ? [{ title: entity.name || entity.title, artist: (entity.artists || []).map((a) => a.name).join(', '), duration: entity.duration, id }]
      : (entity.trackList || []).map((t) => ({
          title: t.title,
          artist: t.subtitle,
          duration: t.duration,
          id: String(t.uri || '').split(':').pop(),
        }));
  return json({ title: entity.name || entity.title || 'Spotify', image, tracks }, 200, 300);
}

/* ---------- Lyrics, images, media, add-ons ---------- */

async function lyrics(params) {
  const target = new URL('https://lyrics-api.boidu.dev/getLyrics');
  for (const key of ['s', 'a', 'd', 'al']) if (params.get(key)) target.searchParams.set(key, params.get(key));
  const response = await fetch(target, { headers: { accept: 'application/json', 'user-agent': 'MetroWave-PWA' } });
  return new Response(response.body, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

async function relay(request, value, hosts, maxAge, types) {
  const target = httpsUrl(value);
  if (!target || !onHost(target.host, hosts)) return json({ error: 'host' }, 400);
  const headers = { 'user-agent': onHost(target.host, ['googlevideo.com']) ? YT_STREAM_CLIENTS[0].userAgent : UA };
  if (onHost(target.host, ['googlevideo.com'])) {
    headers.origin = 'https://www.youtube.com';
    headers.referer = 'https://www.youtube.com/';
  }
  const range = request.headers.get('range');
  if (range) headers.range = range;
  const response = await fetch(target, { headers });
  const type = response.headers.get('content-type') || 'application/octet-stream';
  if (!types.test(type)) return json({ error: 'type' }, 415);
  const out = new Headers({ 'content-type': type, 'cache-control': `private, max-age=${maxAge}`, 'x-content-type-options': 'nosniff' });
  for (const key of ['content-length', 'content-range', 'accept-ranges']) {
    if (response.headers.has(key)) out.set(key, response.headers.get(key));
  }
  return new Response(response.body, { status: response.status, headers: out });
}

/** Add-ons live on addresses chosen by the listener. Only small JSON documents pass through. */
async function addon(params) {
  const target = httpsUrl(params.get('u'));
  if (!target || !target.host.includes('.') || /^[\d.]+$|\.(local|internal|localhost)$|^\[/.test(target.hostname)) return json({ error: 'address' }, 400);
  const response = await fetch(target, { headers: { accept: 'application/json', 'user-agent': 'MetroWave-PWA' } });
  if (Number(response.headers.get('content-length') || 0) > 2_097_152) return json({ error: 'size' }, 413);
  if (!response.ok) return json({ error: 'addon' }, response.status);
  try {
    return json(await response.json());
  } catch {
    return json({ error: 'manifest' }, 415);
  }
}

async function api(request, url) {
  if (!allowed(request, url)) return json({ error: 'origin' }, 403);
  const path = url.pathname.slice('/api/'.length);
  const params = url.searchParams;
  if (path === 'sc-expand') return expandShortLink(params.get('url'));
  if (path.startsWith('sc-like/')) return soundCloudWrite(request, 'like', path.slice(8));
  if (path.startsWith('sc-follow/')) return soundCloudWrite(request, 'follow', path.slice(10));
  if (path.startsWith('sc/')) return soundCloud(request, path.slice(3), params);
  if (path === 'yt/stream') return youTubeStream(request, params);
  if (path.startsWith('yt/')) return youTube(request, path.slice(3), params);
  if (path === 'spotify') return spotify(params);
  if (path === 'lyrics') return lyrics(params);
  if (path === 'img') return relay(request, params.get('u'), IMAGE_HOSTS, 604800, /^image\//i);
  if (path === 'media') return relay(request, params.get('u'), MEDIA_HOSTS, 0, /^(audio|video|application|binary|text\/plain)/i);
  if (path === 'addon') return addon(params);
  return json({ error: 'path' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('origin');
      const cors = ORIGINS.includes(origin)
        ? {
            'access-control-allow-origin': origin,
            'access-control-allow-methods': 'GET, POST, DELETE',
            'access-control-allow-headers': 'content-type, x-sc-token, range',
            'access-control-expose-headers': 'content-length, content-range',
            'access-control-max-age': '86400',
          }
        : {};
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, vary: 'Origin' } });
      const result = await api(request, url).catch(() => json({ error: 'upstream' }, 502));
      const response = new Response(result.body, result);
      response.headers.set('vary', 'Origin');
      for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
      return response;
    }
    const asset = await env.ASSETS.fetch(request);
    const response = new Response(asset.body, asset);
    response.headers.set('x-content-type-options', 'nosniff');
    response.headers.set('x-frame-options', 'DENY');
    // The YouTube player needs to see which site embeds it.
    response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    return response;
  },
};
