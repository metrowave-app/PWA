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
const MEDIA_HOSTS = [
  'sndcdn.com',
  'soundcloud.cloud',
  'googlevideo.com',
  'piped.video',
  'piped.yt',
  'kavin.rocks',
  'ducks.party',
  'private.coffee',
  'adminforge.de',
  'chocolatemoo53.com',
];
const YT_MUSIC_CLIENT_VERSION = '1.20260707.12.00';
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
    clientVersion: '21.26.4',
    clientId: '5',
    userAgent: 'com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    extra: { deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82' },
  },
  {
    clientName: 'ANDROID',
    clientVersion: '21.26.364',
    clientId: '3',
    userAgent: 'com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip',
    extra: { androidSdkVersion: 30, osName: 'Android', osVersion: '11' },
  },
  {
    clientName: 'TVHTML5',
    clientVersion: '7.20260707.07.00',
    clientId: '7',
    userAgent: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/25.lts.30.1034943-gold (unlike Gecko), Unknown_TV_Unknown_0/Unknown (Unknown, Unknown)',
    extra: {},
  },
  {
    clientName: 'TVHTML5_SIMPLY',
    clientVersion: '1.0',
    clientId: '75',
    userAgent: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
    extra: {},
  },
  {
    clientName: 'WEB_EMBEDDED_PLAYER',
    clientVersion: '2.20260708.00.00',
    clientId: '56',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.5 Safari/605.1.15,gzip(gfe)',
    extra: {},
  },
];
const YT_PIPED_APIS = [
  'https://pipedapi.ducks.party',
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
  'https://api.piped.yt',
  'https://pipedapi.adminforge.de',
];
const YT_INVIDIOUS_APIS = ['https://yt.chocolatemoo53.com'];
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

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const streamMemory = new Map();
let sessionPromise = null;

function cookieHeader(jar) {
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join('; ');
}
function absorbCookies(jar, response) {
  const lines = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  for (const line of lines) {
    const pair = line.split(';', 1)[0];
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}
function cacheRequest(path) {
  return new Request(`https://metrowave.internal/${path}`);
}
async function cacheGet(path) {
  try {
    const hit = await caches.default.match(cacheRequest(path));
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}
async function cachePut(path, data, ttl) {
  try {
    await caches.default.put(
      cacheRequest(path),
      new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttl}` } }),
    );
  } catch {}
}

async function openYouTubeSession() {
  const jar = new Map();
  let visitor = '';
  for (const home of ['https://music.youtube.com/', 'https://www.youtube.com/']) {
    try {
      const response = await fetch(home, { headers: { 'user-agent': UA, 'accept-language': 'en', ...(jar.size ? { cookie: cookieHeader(jar) } : {}) } });
      absorbCookies(jar, response);
      const html = await response.text();
      const match = html.match(/"visitorData":"([^"]+)"/);
      if (!visitor && match) visitor = match[1].replace(/\\u0026/g, '&');
    } catch {}
  }
  if (!visitor) {
    try {
      const response = await fetch('https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': YT_STREAM_CLIENTS[0].userAgent,
          'x-youtube-client-name': YT_STREAM_CLIENTS[0].clientId,
          'x-youtube-client-version': YT_STREAM_CLIENTS[0].clientVersion,
          ...(jar.size ? { cookie: cookieHeader(jar) } : {}),
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'VISIONOS',
              clientVersion: '1.02',
              hl: 'en',
              gl: 'US',
              deviceMake: 'Apple',
              deviceModel: 'RealityDevice17,1',
              osName: 'visionOS',
              osVersion: '26.5.23O471',
            },
          },
        }),
      });
      absorbCookies(jar, response);
      const data = await response.json().catch(() => null);
      visitor = data?.responseContext?.visitorData || '';
    } catch {}
  }
  return { visitor, cookie: cookieHeader(jar), at: Date.now() };
}
function youTubeSession(refresh = false) {
  if (refresh) sessionPromise = null;
  if (!sessionPromise) {
    sessionPromise = openYouTubeSession();
    sessionPromise.then((session) => {
      if (!session.visitor && !session.cookie) sessionPromise = null;
    });
  }
  return sessionPromise;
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

function streamPayload(format, duration, client) {
  return {
    url: format.url,
    mime: (format.mimeType || format.mime || 'audio/mp4').split(';')[0],
    itag: format.itag || null,
    kbps: (() => {
      const raw = Number(format.bitrate || format.kbps || 0);
      return raw > 1000 ? Math.round(raw / 1000) : Math.round(raw);
    })(),
    duration: duration || null,
    client,
  };
}

async function youTubePlayer(videoId, client, lang, country, session) {
  const payload = {
    context: {
      client: {
        clientName: client.clientName,
        clientVersion: client.clientVersion,
        hl: lang,
        gl: country,
        ...(session?.visitor ? { visitorData: session.visitor } : {}),
        ...client.extra,
      },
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
    ...(session?.visitor ? { 'x-goog-visitor-id': session.visitor } : {}),
    ...(session?.cookie ? { cookie: session.cookie } : {}),
  };
  try {
    const response = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!response.ok) return { data: null, attempt: { client: client.clientName, status: response.status, reason: `HTTP ${response.status}` } };
    const data = await response.json().catch(() => null);
    if (!data) return { data: null, attempt: { client: client.clientName, status: response.status, reason: 'invalid json' } };
    return {
      data,
      attempt: {
        client: client.clientName,
        status: response.status,
        playability: data.playabilityStatus?.status || null,
        reason: data.playabilityStatus?.reason || null,
      },
    };
  } catch (error) {
    return { data: null, attempt: { client: client.clientName, status: 0, reason: error?.message || 'fetch failed' } };
  }
}

function pickPublicAudio(streams, quality) {
  const audio = (streams || []).filter((stream) => stream?.url?.startsWith('https://') && /^audio\//.test(stream.mimeType || stream.type || ''));
  if (!audio.length) return null;
  const mp4 = audio.filter((stream) => /mp4|m4a|aac/i.test(`${stream.mimeType || ''} ${stream.type || ''} ${stream.format || ''}`));
  const pool = mp4.length ? mp4 : audio;
  pool.sort((a, b) => (quality === 'LOW' ? (a.bitrate || 0) - (b.bitrate || 0) : (b.bitrate || 0) - (a.bitrate || 0)));
  return pool[0];
}

async function publicYouTubeStream(videoId, quality, attempts) {
  for (const base of YT_PIPED_APIS) {
    try {
      const response = await fetch(`${base}/streams/${videoId}`, { headers: { accept: 'application/json', 'user-agent': UA } });
      const data = await response.json().catch(() => null);
      const format = pickPublicAudio(data?.audioStreams, quality);
      attempts.push({ client: `piped:${new URL(base).host}`, status: response.status, reason: format ? null : String(data?.error || `HTTP ${response.status}`).slice(0, 180) });
      if (format) {
        return streamPayload(
          { url: format.url, mimeType: format.mimeType, bitrate: format.bitrate, itag: format.itag },
          Number(data.duration) || null,
          `piped:${new URL(base).host}`,
        );
      }
    } catch (error) {
      attempts.push({ client: `piped:${new URL(base).host}`, status: 0, reason: error?.message || 'fetch failed' });
    }
  }
  for (const base of YT_INVIDIOUS_APIS) {
    try {
      const response = await fetch(`${base}/api/v1/videos/${videoId}?local=true`, { headers: { accept: 'application/json', 'user-agent': UA } });
      const data = await response.json().catch(() => null);
      const format = pickPublicAudio(
        (data?.adaptiveFormats || []).map((item) => ({ ...item, mimeType: item.mimeType || item.type, bitrate: Number(item.bitrate) || 0 })),
        quality,
      );
      attempts.push({ client: `invidious:${new URL(base).host}`, status: response.status, reason: format ? null : String(data?.error || `HTTP ${response.status}`).slice(0, 180) });
      if (format) {
        return streamPayload(
          { url: format.url, mimeType: format.mimeType || format.type, bitrate: Number(format.bitrate) || 0, itag: format.itag },
          Number(data.lengthSeconds) || null,
          `invidious:${new URL(base).host}`,
        );
      }
    } catch (error) {
      attempts.push({ client: `invidious:${new URL(base).host}`, status: 0, reason: error?.message || 'fetch failed' });
    }
  }
  return null;
}

async function resolveYouTubeStream(videoId, lang, country, quality) {
  const attempts = [];
  const challenged = (attempt) => /not a bot|LOGIN_REQUIRED|HTTP 403|HTTP 429/i.test(`${attempt.playability || ''} ${attempt.reason || ''}`);
  for (let round = 0; round < 5; round++) {
    const session = await youTubeSession(round > 0);
    const clients = round < 2 ? YT_STREAM_CLIENTS.slice(0, 2) : YT_STREAM_CLIENTS;
    let blocked = 0;
    for (const client of clients) {
      const { data, attempt } = await youTubePlayer(videoId, client, lang, country, session);
      attempts.push({ ...attempt, visitor: !!session.visitor, round });
      if (challenged(attempt)) blocked++;
      if (data?.playabilityStatus?.status && data.playabilityStatus.status !== 'OK') continue;
      const format = pickAudioFormat(data?.streamingData, quality);
      if (!format?.url?.startsWith('https://')) continue;
      return {
        stream: streamPayload(format, Number(data.videoDetails?.lengthSeconds) || null, client.clientName),
        attempts,
      };
    }
    if (round < 4) await pause(blocked ? 700 * (round + 1) : 300);
  }
  const fallback = await publicYouTubeStream(videoId, quality, attempts);
  return { stream: fallback, attempts };
}

async function youTubeStream(request, params) {
  if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method' }, 405);
  const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
  const videoId = body.videoId || params.get('id') || '';
  if (!/^[\w-]{11}$/.test(videoId)) return json({ error: 'id' }, 400);
  const lang = /^[a-z]{2}(-[A-Z]{2})?$/.test(body.hl || params.get('hl') || '') ? body.hl || params.get('hl') : 'en';
  const country = /^[A-Z]{2}$/.test(body.gl || params.get('gl') || '') ? body.gl || params.get('gl') : request.cf?.country || 'US';
  const quality = body.quality || params.get('quality') || 'AUTO';
  const key = `stream/${videoId}/${quality === 'LOW' ? 'LOW' : 'AUTO'}`;
  const memory = streamMemory.get(key);
  if (memory && Date.now() - memory.at < 25 * 60 * 1000) return json(memory.stream);
  const cached = await cacheGet(key);
  if (cached?.url?.startsWith('https://')) {
    streamMemory.set(key, { stream: cached, at: Date.now() });
    return json(cached);
  }
  const { stream, attempts } = await resolveYouTubeStream(videoId, lang, country, quality);
  if (!stream?.url?.startsWith('https://')) return json({ error: 'stream', attempts }, 502);
  streamMemory.set(key, { stream, at: Date.now() });
  await cachePut(key, stream, 1500);
  return json(stream);
}

async function youTube(request, endpoint, params) {
  if (request.method !== 'POST' || !YT_ENDPOINTS.has(endpoint)) return json({ error: 'path' }, 404);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: 'body' }, 400);
  const lang = /^[a-z]{2}(-[A-Z]{2})?$/.test(body.hl || '') ? body.hl : 'en';
  const country = /^[A-Z]{2}$/.test(body.gl || '') ? body.gl : request.cf?.country || 'US';
  delete body.hl;
  delete body.gl;
  const cachePath = `catalogue/${endpoint}/${await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ body, lang, country, q: params.toString() }))).then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''))}`;
  const cached = await cacheGet(cachePath);
  if (cached) return json(cached, 200, 60);
  const target = new URL(`https://music.youtube.com/youtubei/v1/${endpoint}`);
  target.searchParams.set('prettyPrint', 'false');
  for (const key of ['ctoken', 'continuation', 'type']) if (params.has(key)) target.searchParams.set(key, params.get(key));
  let lastStatus = 502;
  for (let attempt = 0; attempt < 4; attempt++) {
    const session = await youTubeSession(attempt > 0);
    const response = await fetch(target, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://music.youtube.com',
        referer: 'https://music.youtube.com/',
        'user-agent': UA,
        'x-youtube-client-name': '67',
        'x-youtube-client-version': YT_MUSIC_CLIENT_VERSION,
        ...(session.visitor ? { 'x-goog-visitor-id': session.visitor } : {}),
        ...(session.cookie ? { cookie: session.cookie } : {}),
      },
      body: JSON.stringify({
        ...body,
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: YT_MUSIC_CLIENT_VERSION,
            hl: lang,
            gl: country,
            ...(session.visitor ? { visitorData: session.visitor } : {}),
          },
          user: {},
        },
      }),
    });
    lastStatus = response.status;
    const data = await response.json().catch(() => null);
    if (response.ok && data) {
      await cachePut(cachePath, data, 90);
      return json(data, 200, 60);
    }
    if (response.status !== 403 && response.status !== 429 && response.status !== 502) break;
    await pause(200 * (attempt + 1));
  }
  return json({ error: 'youtube', status: lastStatus }, lastStatus === 403 || lastStatus === 429 ? lastStatus : 502);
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
  const youtubeMedia = onHost(target.host, MEDIA_HOSTS.filter((host) => host !== 'sndcdn.com' && host !== 'soundcloud.cloud'));
  const headers = { 'user-agent': youtubeMedia ? YT_STREAM_CLIENTS[0].userAgent : UA };
  if (youtubeMedia) {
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
