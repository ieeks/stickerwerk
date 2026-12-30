// This Worker only reads public posts and their X-hosted media.
// It accepts IDs and attachment indices, never arbitrary destination URLs.
const MAX_BYTES = 40 * 1024 * 1024;
const ID = /^\d{1,25}$/;
class ImportError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
function safeMediaUrl(input) {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || !['pbs.twimg.com', 'video.twimg.com'].includes(url.hostname) || url.username || url.password || (url.port && url.port !== '443')) return null;
    return url.href;
  } catch { return null; }
}
export function extractMedia(tweet) {
  const results = [];
  // Syndication uses mediaDetails. Keep the older alias for existing responses.
  const details = Array.isArray(tweet.mediaDetails) ? tweet.mediaDetails : Array.isArray(tweet.media_details) ? tweet.media_details : [];
  for (const media of details) {
    if (media.type === 'photo') {
      const url = safeMediaUrl(media.media_url_https);
      if (url) results.push({ type: 'photo', url, width: media.original_info?.width, height: media.original_info?.height });
    } else if (['video', 'animated_gif'].includes(media.type)) {
      const variants = (media.video_info?.variants || []).filter(v => v.content_type === 'video/mp4' && safeMediaUrl(v.url)).sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0));
      // Avoid multi-megabit sources for a 512px sticker when a lower rendition exists.
      const best = variants.filter(v => (v.bitrate || 0) <= 1500000).at(-1) || variants[0];
      if (best) results.push({ type: media.type, url: safeMediaUrl(best.url), width: media.original_info?.width, height: media.original_info?.height });
    }
  }
  if (!results.length) {
    for (const photo of tweet.photos || []) { const url = safeMediaUrl(photo.url); if (url) results.push({ type: 'photo', url, width: photo.width, height: photo.height }); }
    const video = (tweet.video?.variants || []).filter(v => (v.type || v.content_type) === 'video/mp4' && safeMediaUrl(v.src || v.url)).at(-1);
    if (video) results.push({ type: 'video', url: safeMediaUrl(video.src || video.url) });
  }
  return results.slice(0, 8);
}
async function publicPostFallback(id, fetcher) {
  const response = await fetcher('https://api.fxtwitter.com/status/' + id, {
    headers: { Accept: 'application/json', 'User-Agent': 'stickerwerk/0.2 (+https://manuel.tools/stickerwerk/)' },
    redirect: 'manual', signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) { await response.body?.cancel(); return null; }
  const { code, tweet } = await response.json();
  if (code !== 200 || tweet?.id !== id || tweet.author?.protected) return null;
  const { all, photos = [], videos = [] } = tweet.media || {};
  const items = Array.isArray(all) && all.length ? all : [...photos, ...videos];
  const media = [];
  for (const item of items.slice(0, 8)) {
    const url = safeMediaUrl(item?.url);
    if (!url) return null; // Never shift indices when an attachment is rejected.
    const { hostname, pathname } = new URL(url);
    const photo = item.type === 'photo' && hostname === 'pbs.twimg.com';
    const video = ['gif', 'video'].includes(item.type) && hostname === 'video.twimg.com' && /\.mp4$/i.test(pathname);
    if (!photo && !video) return null;
    media.push({ type: item.type === 'gif' ? 'animated_gif' : item.type, url, width: item.width, height: item.height });
  }
  return { id, text: String(tweet.text || '').slice(0, 8000), author: String(tweet.author?.name || '').slice(0, 120),
    handle: String(tweet.author?.screen_name || '').slice(0, 50), media };
}
export async function fetchPost(id, fetcher = fetch, allowFallback = false) {
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const url = new URL('https://cdn.syndication.twimg.com/tweet-result');
  url.searchParams.set('id', id); url.searchParams.set('lang', 'en'); url.searchParams.set('token', token);
  const response = await fetcher(url.href, { headers: { Accept: 'application/json', 'User-Agent': 'stickerwerk/0.1 (+https://manuel.tools/stickerwerk/)' }, redirect: 'manual', signal: AbortSignal.timeout(13000) });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 403 && allowFallback) {
      const post = await publicPostFallback(id, fetcher).catch(() => null);
      if (post) return post;
      throw new ImportError('X lehnt den Abruf ab (HTTP 403). Auch FxTwitter konnte den Post nicht laden. Bitte die Datei direkt importieren.', 502);
    }
    const message = response.status === 403
      ? 'X lehnt den automatischen Abruf ab (HTTP 403). Bitte die Datei direkt importieren.'
      : `Der X-Abruf ist fehlgeschlagen (HTTP ${response.status}). Bitte die Datei direkt importieren.`;
    throw new ImportError(message, response.status === 429 ? 429 : 502);
  }
  const tweet = await response.json();
  if (!tweet.id_str || tweet.__typename === 'TweetTombstone' || tweet.id_str !== id) throw new ImportError('Der Post ist nicht öffentlich abrufbar, gelöscht oder von X eingeschränkt.', 404);
  return { id, text: String(tweet.text || '').slice(0, 8000), author: String(tweet.user?.name || '').slice(0, 120), handle: String(tweet.user?.screen_name || '').slice(0, 50), media: extractMedia(tweet) };
}
function cors(origin) { return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }; }
function json(data, status, origin) { return new Response(JSON.stringify(data), { status, headers: { ...cors(origin), 'Content-Type': 'application/json; charset=utf-8' } }); }
async function mediaResponse(source, origin, fetcher) {
  let url = source.url, upstream;
  for (let redirects = 0; redirects < 4; redirects++) {
    upstream = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(45000), headers: { Accept: 'image/*,video/mp4' } });
    if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
    const location = upstream.headers.get('Location'); const next = location && safeMediaUrl(new URL(location, url).href);
    if (!next) throw new ImportError('X hat auf eine nicht erlaubte Medienadresse umgeleitet.', 502);
    await upstream.body?.cancel(); url = next;
  }
  if (!upstream?.ok) throw new ImportError('Dieses Medium kann bei X gerade nicht geladen werden.', 502);
  const type = (upstream.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'video/mp4'].includes(type)) { await upstream.body?.cancel(); throw new ImportError('X hat kein unterstütztes Bild oder Video geliefert.', 502); }
  const length = Number(upstream.headers.get('Content-Length') || 0);
  if (length > MAX_BYTES) { await upstream.body?.cancel(); throw new ImportError('Das Medium ist größer als 40 MB. Bitte eine kürzere Datei importieren.', 413); }
  // Buffer with a hard bound before returning, so oversized chunked responses
  // produce a real JSON error rather than a truncated file with a 200 status.
  const reader = upstream.body?.getReader();
  if (!reader) throw new ImportError('X hat ein leeres Medium geliefert.', 502);
  const parts = []; let size = 0;
  try {
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > MAX_BYTES) { await reader.cancel(); throw new ImportError('Das Medium ist größer als 40 MB.', 413); } parts.push(value); }
  } finally { reader.releaseLock(); }
  return new Response(new Blob(parts, { type }), { headers: { ...cors(origin), 'Content-Type': type, 'Content-Length': String(size), 'Content-Disposition': 'inline' } });
}
export async function handle(request, env = {}, fetcher = fetch) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || 'https://manuel.tools,https://ieeks.github.io').split(',').map(s => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return new Response('Diese Website ist für den Importdienst nicht freigegeben.', { status: 403 });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== 'GET') return json({ error: 'Nur lesende Anfragen sind erlaubt.' }, 405, origin);
  try {
    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'stickerwerk-import', version: '0.2.0' }, 200, origin);
    if (!['/post', '/media'].includes(url.pathname)) throw new ImportError('Unbekannter Importpfad.', 404);
    const id = url.searchParams.get('id'); if (!id || !ID.test(id)) throw new ImportError('Ungültige Post-ID.');
    if (env.REQUEST_RATE_LIMITER) {
      const { success } = await env.REQUEST_RATE_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
      if (!success) throw new ImportError('Zu viele Abrufe. Bitte in einer Minute erneut versuchen.', 429);
    }
    const post = await fetchPost(id, fetcher, env.FX_FALLBACK === 'true');
    if (url.pathname === '/post') return json({ ...post, media: post.media.map(({ url: _, ...details }) => details) }, 200, origin);
    const index = url.searchParams.get('index');
    if (!/^[0-7]$/.test(index || '') || !post.media[Number(index)]) throw new ImportError('Dieses Medium gibt es in diesem Post nicht.', 404);
    return await mediaResponse(post.media[Number(index)], origin, fetcher);
  } catch (error) {
    return json({ error: error instanceof ImportError ? error.message : 'X ist momentan nicht erreichbar. Bitte die Datei direkt importieren.' }, error instanceof ImportError ? error.status : 502, origin);
  }
}
// Cloudflare supplies an ExecutionContext as argument 3, not a fetch function.
export default { fetch(request, env) { return handle(request, env); } };
