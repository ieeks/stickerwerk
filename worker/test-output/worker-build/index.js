var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// index.mjs
var MAX_BYTES = 40 * 1024 * 1024;
var ID = /^\d{1,25}$/;
var ImportError = class extends Error {
  static {
    __name(this, "ImportError");
  }
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
};
function safeMediaUrl(input) {
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || !["pbs.twimg.com", "video.twimg.com"].includes(url.hostname) || url.username || url.password || url.port && url.port !== "443") return null;
    return url.href;
  } catch {
    return null;
  }
}
__name(safeMediaUrl, "safeMediaUrl");
function extractMedia(tweet) {
  const results = [];
  for (const media of tweet.media_details || []) {
    if (media.type === "photo") {
      const url = safeMediaUrl(media.media_url_https);
      if (url) results.push({ type: "photo", url, width: media.original_info?.width, height: media.original_info?.height });
    } else if (["video", "animated_gif"].includes(media.type)) {
      const variants = (media.video_info?.variants || []).filter((v) => v.content_type === "video/mp4" && safeMediaUrl(v.url)).sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0));
      const best = variants.filter((v) => (v.bitrate || 0) <= 15e5).at(-1) || variants[0];
      if (best) results.push({ type: media.type, url: safeMediaUrl(best.url), width: media.original_info?.width, height: media.original_info?.height });
    }
  }
  if (!results.length) {
    for (const photo of tweet.photos || []) {
      const url = safeMediaUrl(photo.url);
      if (url) results.push({ type: "photo", url, width: photo.width, height: photo.height });
    }
    const video = (tweet.video?.variants || []).filter((v) => (v.type || v.content_type) === "video/mp4" && safeMediaUrl(v.src || v.url)).at(-1);
    if (video) results.push({ type: "video", url: safeMediaUrl(video.src || video.url) });
  }
  return results.slice(0, 8);
}
__name(extractMedia, "extractMedia");
async function fetchPost(id, fetcher = fetch) {
  const token = (Number(id) / 1e15 * Math.PI).toString(36).replace(/(0+|\.)/g, "");
  const url = new URL("https://cdn.syndication.twimg.com/tweet-result");
  url.searchParams.set("id", id);
  url.searchParams.set("lang", "en");
  url.searchParams.set("token", token);
  const response = await fetcher(url.href, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(2e4) });
  if (!response.ok) throw new ImportError("X stellt diesen Post gerade nicht bereit. Bitte die Datei direkt importieren.", response.status === 429 ? 429 : 502);
  const tweet = await response.json();
  if (!tweet.id_str || tweet.__typename === "TweetTombstone" || tweet.id_str !== id) throw new ImportError("Der Post ist nicht \xF6ffentlich abrufbar, gel\xF6scht oder von X eingeschr\xE4nkt.", 404);
  return { id, text: String(tweet.text || "").slice(0, 8e3), author: String(tweet.user?.name || "").slice(0, 120), handle: String(tweet.user?.screen_name || "").slice(0, 50), media: extractMedia(tweet) };
}
__name(fetchPost, "fetchPost");
function cors(origin) {
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
}
__name(cors, "cors");
function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors(origin), "Content-Type": "application/json; charset=utf-8" } });
}
__name(json, "json");
async function mediaResponse(source, origin, fetcher) {
  let url = source.url, upstream;
  for (let redirects = 0; redirects < 4; redirects++) {
    upstream = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(45e3), headers: { Accept: "image/*,video/mp4" } });
    if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
    const location = upstream.headers.get("Location");
    const next = location && safeMediaUrl(new URL(location, url).href);
    if (!next) throw new ImportError("X hat auf eine nicht erlaubte Medienadresse umgeleitet.", 502);
    await upstream.body?.cancel();
    url = next;
  }
  if (!upstream?.ok) throw new ImportError("Dieses Medium kann bei X gerade nicht geladen werden.", 502);
  const type = (upstream.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "video/mp4"].includes(type)) {
    await upstream.body?.cancel();
    throw new ImportError("X hat kein unterst\xFCtztes Bild oder Video geliefert.", 502);
  }
  const length = Number(upstream.headers.get("Content-Length") || 0);
  if (length > MAX_BYTES) {
    await upstream.body?.cancel();
    throw new ImportError("Das Medium ist gr\xF6\xDFer als 40 MB. Bitte eine k\xFCrzere Datei importieren.", 413);
  }
  const reader = upstream.body?.getReader();
  if (!reader) throw new ImportError("X hat ein leeres Medium geliefert.", 502);
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new ImportError("Das Medium ist gr\xF6\xDFer als 40 MB.", 413);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Response(new Blob(parts, { type }), { headers: { ...cors(origin), "Content-Type": type, "Content-Length": String(size), "Content-Disposition": "inline" } });
}
__name(mediaResponse, "mediaResponse");
async function handle(request, env = {}, fetcher = fetch) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "https://manuel.tools,https://ieeks.github.io").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return new Response("Diese Website ist f\xFCr den Importdienst nicht freigegeben.", { status: 403 });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== "GET") return json({ error: "Nur lesende Anfragen sind erlaubt." }, 405, origin);
  try {
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ ok: true, service: "stickerwerk-import", version: "0.1.0" }, 200, origin);
    if (!["/post", "/media"].includes(url.pathname)) throw new ImportError("Unbekannter Importpfad.", 404);
    const id = url.searchParams.get("id");
    if (!id || !ID.test(id)) throw new ImportError("Ung\xFCltige Post-ID.");
    if (env.REQUEST_RATE_LIMITER) {
      const { success } = await env.REQUEST_RATE_LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
      if (!success) throw new ImportError("Zu viele Abrufe. Bitte in einer Minute erneut versuchen.", 429);
    }
    const post = await fetchPost(id, fetcher);
    if (url.pathname === "/post") return json({ ...post, media: post.media.map(({ url: _, ...details }) => details) }, 200, origin);
    const index = url.searchParams.get("index");
    if (!/^[0-7]$/.test(index || "") || !post.media[Number(index)]) throw new ImportError("Dieses Medium gibt es in diesem Post nicht.", 404);
    return await mediaResponse(post.media[Number(index)], origin, fetcher);
  } catch (error) {
    return json({ error: error instanceof ImportError ? error.message : "X ist momentan nicht erreichbar. Bitte die Datei direkt importieren." }, error instanceof ImportError ? error.status : 502, origin);
  }
}
__name(handle, "handle");
var index_default = { fetch(request, env) {
  return handle(request, env);
} };
export {
  index_default as default,
  extractMedia,
  fetchPost,
  handle
};
//# sourceMappingURL=index.js.map
