import { parseGIF, decompressFrame } from 'gifuct-js';

export const makeCanvas = (w = 512, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function eventOnce(el, success, failure = 'error', timeout = 20000) {
  return new Promise((resolve, reject) => {
    const finish = (error) => { clearTimeout(timer); el.removeEventListener(success, ok); el.removeEventListener(failure, bad); error ? reject(error) : resolve(); };
    const ok = () => finish();
    const bad = () => finish(new Error('Dieses Dateiformat kann dein Browser nicht lesen. Bitte PNG, JPG, GIF, WebP oder MP4 verwenden.'));
    const timer = setTimeout(() => finish(new Error('Die Datei konnte nicht rechtzeitig geladen werden.')), timeout);
    el.addEventListener(success, ok, { once: true }); el.addEventListener(failure, bad, { once: true });
  });
}
export async function seek(video, seconds) {
  const target = Math.max(0, Math.min(seconds, Math.max(0, video.duration - 0.015)));
  if (Math.abs(video.currentTime - target) < 0.008 && video.readyState >= 2) return;
  const waiting = eventOnce(video, 'seeked'); video.currentTime = target; await waiting;
}
export async function loadMedia(file) {
  if (!file || file.size > 40 * 1024 * 1024) throw new Error('Bitte eine Datei mit maximal 40 MB wählen.');
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const magic = new TextDecoder().decode(bytes);
  if (magic.startsWith('GIF8')) return loadGIF(await file.arrayBuffer());
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
      const video = document.createElement('video');
      video.muted = true; video.playsInline = true; video.preload = 'auto';
      const waiting = eventOnce(video, 'loadeddata'); video.src = url; video.load(); await waiting;
      if (!Number.isFinite(video.duration) || !video.videoWidth) throw new Error('Dieses Video kann nicht gelesen werden.');
      return { kind: 'video', width: video.videoWidth, height: video.videoHeight, duration: video.duration, drawable: () => video, video,
        async prepare(t) { await seek(video, t); }, dispose() { video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); } };
    }
    if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) throw new Error('Bitte SVG vor dem Import als PNG speichern.');
    if (magic.startsWith('RIFF') && magic.slice(8, 12) === 'WEBP') {
      const all = new Uint8Array(await file.arrayBuffer());
      if (new TextDecoder('latin1').decode(all.slice(12)).includes('ANIM')) {
        if (!('ImageDecoder' in window) || !await ImageDecoder.isTypeSupported('image/webp')) {
          throw new Error('Animiertes WebP kann dieser Browser noch nicht bearbeiten. Bitte dieselbe Animation als GIF oder Video importieren.');
        }
        const decoder = new ImageDecoder({ data: all, type: 'image/webp' }); await decoder.tracks.ready;
        const frames = []; let duration = 0;
        // Keep only metadata; decoded frames are closed immediately.
        for (let i = 0; i < decoder.tracks.selectedTrack.frameCount; i++) {
          const { image } = await decoder.decode({ frameIndex: i });
          frames.push({ end: duration + (image.duration || 100000) / 1e6 }); duration = frames.at(-1).end; image.close();
          if (frames.length > 2000) throw new Error('Diese Animation hat zu viele Einzelbilder.');
        }
        const canvas = makeCanvas(); let last = -1;
        const media = { kind: 'webp', width: 512, height: 512, duration, drawable: () => canvas,
          async prepare(t) {
            let i = frames.findIndex(f => f.end > t); if (i < 0) i = frames.length - 1;
            if (i === last) return;
            const { image } = await decoder.decode({ frameIndex: i });
            media.width = image.displayWidth; media.height = image.displayHeight;
            canvas.width = media.width; canvas.height = media.height; canvas.getContext('2d').drawImage(image, 0, 0); image.close(); last = i;
          }, dispose() { decoder.close(); URL.revokeObjectURL(url); } };
        await media.prepare(0); return media;
      }
    }
    const image = new Image(); const waiting = eventOnce(image, 'load'); image.src = url; await waiting;
    if (image.naturalWidth * image.naturalHeight > 40000000) throw new Error('Das Bild ist zu groß. Bitte zuerst auf maximal 40 Megapixel verkleinern.');
    return { kind: 'image', width: image.naturalWidth, height: image.naturalHeight, duration: 0, drawable: () => image, async prepare() {}, dispose() { URL.revokeObjectURL(url); } };
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}
function loadGIF(buffer) {
  const gif = parseGIF(buffer);
  const width = gif.lsd.width, height = gif.lsd.height;
  if (width * height > 16000000) throw new Error('Das GIF ist zu groß. Bitte auf maximal 16 Megapixel verkleinern.');
  const frames = gif.frames.filter(f => f.image);
  if (!frames.length || frames.length > 2000) throw new Error('Dieses GIF hat keine oder zu viele Einzelbilder.');
  let duration = 0;
  const ends = frames.map(f => (duration += (f.gce?.delay || 10) / 100));
  const canvas = makeCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
  const patch = makeCanvas(); let current = -1, previous, restored;
  function background(frame, dims) {
    ctx.clearRect(dims.left, dims.top, dims.width, dims.height);
    const transparent = frame?.gce?.extras?.transparentColorGiven;
    const rgb = gif.gct?.[gif.lsd.backgroundColorIndex];
    if (!transparent && rgb) { ctx.fillStyle = `rgb(${rgb.join(',')})`; ctx.fillRect(dims.left, dims.top, dims.width, dims.height); }
  }
  function reset() { background(frames[0], { left: 0, top: 0, width, height }); current = -1; previous = null; restored = null; }
  reset();
  return { kind: 'gif', width, height, duration, drawable: () => canvas,
    async prepare(t) {
      let target = ends.findIndex(end => end > t); if (target < 0) target = ends.length - 1;
      if (target < current) reset();
      for (let i = current + 1; i <= target; i++) {
        if (previous?.disposalType === 2) background(frames[i - 1], previous.dims);
        else if (previous?.disposalType === 3 && restored) ctx.putImageData(restored, 0, 0);
        const frame = decompressFrame(frames[i], gif.gct, true);
        restored = frame.disposalType === 3 ? ctx.getImageData(0, 0, width, height) : null;
        patch.width = frame.dims.width; patch.height = frame.dims.height;
        patch.getContext('2d').putImageData(new ImageData(frame.patch, patch.width, patch.height), 0, 0);
        ctx.drawImage(patch, frame.dims.left, frame.dims.top); previous = frame; current = i;
      }
    }, dispose() { canvas.width = canvas.height = 1; patch.width = patch.height = 1; } };
}
export function demoMedia() {
  const canvas = makeCanvas(); const ctx = canvas.getContext('2d');
  ctx.translate(256, 256); ctx.rotate(-0.09);
  ctx.fillStyle = '#c9f269';
  ctx.beginPath();
  for (let i = 0; i < 80; i++) {
    const a = i / 80 * Math.PI * 2, r = 177 + Math.sin(a * 7) * 15;
    const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#18221e';
  ctx.beginPath(); ctx.ellipse(-54, -24, 15, 27, -0.12, 0, Math.PI * 2); ctx.ellipse(54, -24, 15, 27, 0.12, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#18221e'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 19, 62, 0.16, Math.PI - 0.16); ctx.stroke();
  ctx.fillStyle = '#ff8b87'; ctx.beginPath(); ctx.ellipse(-102, 27, 23, 12, 0.1, 0, Math.PI * 2); ctx.ellipse(102, 27, 23, 12, -0.1, 0, Math.PI * 2); ctx.fill();
  return { kind: 'demo', width: 512, height: 512, duration: 0, drawable: () => canvas, async prepare() {}, dispose() {} };
}
export function postMedia(post) {
  const canvas = makeCanvas(); const ctx = canvas.getContext('2d');
  const decode = text => String(text).replace(/&(amp|lt|gt|quot|apos);/g, (_, key) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[key]);
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(15, 20, 482, 472, 28); ctx.fill();
  ctx.fillStyle = '#18221e'; ctx.textBaseline = 'top'; ctx.font = '800 23px system-ui, sans-serif';
  ctx.fillText(decode(post.author || 'X-Post').slice(0, 27), 41, 46, 420);
  ctx.fillStyle = '#64736b'; ctx.font = '16px system-ui, sans-serif'; ctx.fillText(`@${post.handle || 'x'}`, 41, 78, 420);
  const text = decode(post.text || '').replace(/https:\/\/t\.co\/\w+/g, '').trim();
  let size = 27, lines = [];
  do {
    ctx.font = `500 ${size}px system-ui, sans-serif`; lines = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) { const next = line ? `${line} ${word}` : word; if (ctx.measureText(next).width > 422 && line) { lines.push(line); line = word; } else line = next; }
      lines.push(line);
    }
    if (lines.length * size * 1.27 <= 325 || size <= 14) break;
    size -= 1;
  } while (true);
  ctx.fillStyle = '#18221e';
  const count = Math.floor(330 / (size * 1.27));
  lines.slice(0, count).forEach((line, i) => ctx.fillText(i === count - 1 && lines.length > count ? line.slice(0, -3) + '…' : line, 41, 122 + i * size * 1.27, 422));
  return { kind: 'post', width: 512, height: 512, duration: 0, drawable: () => canvas, async prepare() {}, dispose() {} };
}
