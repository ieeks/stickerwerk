import test from 'node:test';
import assert from 'node:assert/strict';
import { postId, serviceOrigin } from '../src/xlink.mjs';
import { extractMedia, handle } from '../worker/index.mjs';
const origin = 'https://manuel.tools';
const req = (path, site = origin, init = {}) => new Request(`https://import.example${path}`, { ...init, headers: { Origin: site, ...init.headers } });
// Match the syndication response shape; the legacy snake_case field is optional.
// https://github.com/vercel/react-tweet/blob/main/packages/react-tweet/src/api/types/tweet.ts
const fixture = { id_str: '12345', __typename: 'Tweet', text: 'Example', user: { name: 'Example', screen_name: 'example' }, mediaDetails: [
  { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/example.jpg', original_info: { width: 800, height: 600 } },
  { type: 'animated_gif', video_info: { variants: [{ content_type: 'video/mp4', bitrate: 3000000, url: 'https://video.twimg.com/high.mp4' }, { content_type: 'video/mp4', bitrate: 800000, url: 'https://video.twimg.com/small.mp4' }] } },
] };
test('X links preserve long IDs, mobile links, attachment paths and query strings', () => {
  assert.equal(postId('https://x.com/felixflaus/status/2131257830502219906?s=12'), '2131257830502219906');
  assert.equal(postId('https://twitter.com/i/web/status/12345'), '12345');
  assert.equal(postId('https://mobile.twitter.com/user/status/12345/photo/1'), '12345');
  for (const link of ['https://x.com.evil.example/a/status/12', 'https://x.com@evil.example/a/status/12', 'javascript:alert(1)', 'https://x.com/home', 'http://x.com/a/status/1']) assert.throws(() => postId(link));
});
test('import configuration requires a secure, clean origin', () => {
  assert.equal(serviceOrigin(' https://example.workers.dev/ '), 'https://example.workers.dev');
  assert.equal(serviceOrigin('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  for (const url of ['http://example.com', 'https://user:pass@example.com', 'https://example.com/api', 'https://example.com/?token=abc']) assert.throws(() => serviceOrigin(url));
});
test('media extraction selects a sticker-sized MP4 and filters foreign hosts', () => {
  const media = extractMedia(fixture); assert.equal(media.length, 2); assert.equal(media[1].url, 'https://video.twimg.com/small.mp4');
  assert.deepEqual(media.map(item => item.type), ['photo', 'animated_gif']);
  assert.deepEqual(extractMedia({ mediaDetails: [{ type: 'photo', media_url_https: 'https://evil.example/x.jpg' }] }), []);
});
test('media extraction still accepts the legacy media_details field', () => {
  const media = extractMedia({ media_details: fixture.mediaDetails });
  assert.equal(media.length, 2);
  assert.equal(media[0].url, 'https://pbs.twimg.com/media/example.jpg');
  assert.equal(media[1].url, 'https://video.twimg.com/small.mp4');
});
test('photo and video fallback fields work when there is no mediaDetails list', () => {
  const media = extractMedia({ photos: [{ url: 'https://pbs.twimg.com/media/example.jpg', width: 800, height: 600 }], video: { variants: [{ type: 'video/mp4', src: 'https://video.twimg.com/small.mp4' }] } });
  assert.deepEqual(media.map(item => item.type), ['photo', 'video']);
  assert.equal(media[0].width, 800);
  assert.equal(media[1].url, 'https://video.twimg.com/small.mp4');
});
test('unapproved origins and writes do not reach X', async () => {
  let calls = 0; const noFetch = () => { calls++; throw new Error('should not fetch'); };
  assert.equal((await handle(req('/post?id=12345', 'https://evil.example'), {}, noFetch)).status, 403);
  assert.equal((await handle(req('/post?id=12345', origin, { method: 'POST' }), {}, noFetch)).status, 405);
  assert.equal((await handle(req('/post?id=https://evil.example'), {}, noFetch)).status, 400);
  assert.equal(calls, 0);
});
test('metadata does not expose a generic media proxy', async () => {
  let calledUrl, calledOptions;
  const response = await handle(req('/post?id=12345'), {}, async (url, options) => { calledUrl = url; calledOptions = options; return Response.json(fixture); });
  assert.equal(response.status, 200); assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  const body = await response.json(); assert.equal(body.media.length, 2); assert.equal(body.media[0].url, undefined);
  assert.equal(new URL(calledUrl).hostname, 'cdn.syndication.twimg.com');
  assert.equal(calledOptions.redirect, 'manual');
  assert.match(calledOptions.headers['User-Agent'], /^stickerwerk\//);
});
test('media redirects cannot target external or private services', async () => {
  let calls = 0;
  const response = await handle(req('/media?id=12345&index=0'), {}, async () => ++calls === 1 ? Response.json(fixture) : new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/secrets' } }));
  assert.equal(response.status, 502); assert.equal(calls, 2);
});
test('oversized media is rejected before the browser receives a file', async () => {
  let calls = 0;
  const response = await handle(req('/media?id=12345&index=0'), {}, async () => ++calls === 1 ? Response.json(fixture) : new Response('big', { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(41 * 1024 * 1024) } }));
  assert.equal(response.status, 413);
});
test('public media streams use their real MIME type', async () => {
  let calls = 0;
  const response = await handle(req('/media?id=12345&index=0'), {}, async () => ++calls === 1 ? Response.json(fixture) : new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } }));
  assert.equal(response.status, 200); assert.equal(response.headers.get('Content-Type'), 'image/jpeg'); assert.equal((await response.arrayBuffer()).byteLength, 3);
});
test('unavailable posts and rate limits give useful failures', async () => {
  const rate = { REQUEST_RATE_LIMITER: { limit: async () => ({ success: false }) } };
  assert.equal((await handle(req('/post?id=12345'), rate, async () => { throw Error('must not fetch'); })).status, 429);
  assert.equal((await handle(req('/post?id=12345'), {}, async () => Response.json({}))).status, 404);
  assert.equal((await handle(req('/post?id=12345'), {}, async () => new Response(null, { status: 429 }))).status, 429);
});
test('upstream failures report the X HTTP status without claiming the post is missing', async () => {
  for (const status of [403, 429, 503]) {
    let calls = 0;
    const response = await handle(req('/post?id=12345'), {}, async () => { calls++; return new Response(null, { status }); });
    assert.equal(response.status, status === 429 ? 429 : 502);
    assert.equal(calls, 1);
    const { error } = await response.json();
    assert.match(error, new RegExp(`HTTP ${status}`));
    assert.doesNotMatch(error, /Post gerade nicht bereit|gelöscht/);
  }
});

const exampleId = '2138089997056225373';
const fallbackEnv = { FX_FALLBACK: 'true' };
const clip = 'https://video.twimg.com/tweet_video/example.mp4?tag=1';
const fx = { code: 200, tweet: { id: exampleId, media: { videos: [{ type: 'gif', url: clip }] } } };
test('shared X video link loads GIF metadata and MP4 after a syndication 403', async () => {
  assert.equal(postId('https://x.com/orion_designsx/status/2138089997056225373/video/1?s=46'), exampleId);
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, 'manual');
    if (url.startsWith('https://cdn.syndication.twimg.com/')) return new Response(null, { status: 403 });
    if (url === clip) return new Response('clip', { headers: { 'Content-Type': 'video/mp4' } });
    assert.equal(url, 'https://api.fxtwitter.com/status/' + exampleId);
    return Response.json(fx);
  };
  const post = await handle(req('/post?id=' + exampleId), fallbackEnv, fetcher);
  assert.deepEqual((await post.json()).media, [{ type: 'animated_gif' }]);
  const video = await handle(req('/media?id=' + exampleId + '&index=0'), fallbackEnv, fetcher);
  assert.equal(video.headers.get('Content-Type'), 'video/mp4');
  assert.equal(await video.text(), 'clip');
});
test('fallback rejects mismatched IDs, protected posts and third-party media', async () => {
  for (const update of [{ id: '123' }, { author: { protected: true } }, { media: { all: [{ type: 'gif', url: 'https://example.org/a.mp4' }] } }]) {
    let calls = 0;
    const result = await handle(req('/media?id=' + exampleId + '&index=0'), fallbackEnv, async () =>
      ++calls === 1 ? new Response(null, { status: 403 }) : Response.json({ code: 200, tweet: { ...fx.tweet, ...update } }));
    assert.equal(result.status, 502);
    assert.equal(calls, 2);
  }
});
test('no fallback for tombstones, missing posts or rate limits', async () => {
  for (const response of [Response.json({ __typename: 'TweetTombstone' }), new Response(null, { status: 404 }), new Response(null, { status: 429 })]) {
    let calls = 0;
    await handle(req('/post?id=' + exampleId), fallbackEnv, async () => { calls++; return response; });
    assert.equal(calls, 1);
  }
});
