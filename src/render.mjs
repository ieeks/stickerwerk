import { makeCanvas } from './media.mjs';
const layer = makeCanvas(), outline = makeCanvas(), mask = makeCanvas();
export const rawLayer = makeCanvas();
function shape(ctx, name) {
  ctx.beginPath();
  if (name === 'circle') ctx.arc(256, 256, 232, 0, Math.PI * 2);
  else if (name === 'round') ctx.roundRect(24, 24, 464, 464, 80);
  else if (name === 'heart') {
    ctx.moveTo(256, 465); ctx.bezierCurveTo(180, 400, 28, 284, 28, 161);
    ctx.bezierCurveTo(28, 35, 183, 15, 256, 122); ctx.bezierCurveTo(329, 15, 484, 35, 484, 161);
    ctx.bezierCurveTo(484, 284, 332, 400, 256, 465); ctx.closePath();
  } else ctx.rect(0, 0, 512, 512);
}
function cutColor(ctx, hex, tolerance) {
  const rgba = ctx.getImageData(0, 0, 512, 512), d = rgba.data;
  const target = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  for (let i = 0; i < d.length; i += 4) {
    const distance = Math.hypot(d[i] - target[0], d[i + 1] - target[1], d[i + 2] - target[2]);
    d[i + 3] = Math.round(d[i + 3] * Math.max(0, Math.min(1, (distance - tolerance) / 22)));
  }
  ctx.putImageData(rgba, 0, 0);
}
function caption(ctx, state) {
  if (!state.text.trim()) return;
  const weight = state.font === 'meme' ? 900 : 800;
  const family = state.font === 'meme' ? 'Impact, "Arial Black", sans-serif' : 'system-ui, -apple-system, sans-serif';
  let size = state.textSize, lines;
  do {
    ctx.font = `${weight} ${size}px ${family}`; lines = [];
    for (const paragraph of state.text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > 440 && line) { lines.push(line); line = word; } else line = next;
      }
      lines.push(line);
    }
    if (lines.length <= 4 && lines.every(l => ctx.measureText(l).width <= 450)) break;
    size -= 2;
  } while (size > 14);
  const lineHeight = size * 1.12;
  const top = state.textPosition === 'top' ? 40 : state.textPosition === 'middle' ? 256 - lines.length * lineHeight / 2 : 477 - lines.length * lineHeight;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.18; ctx.strokeStyle = state.textColor.toLowerCase() === '#18221e' ? '#ffffff' : '#18221e'; ctx.fillStyle = state.textColor;
  lines.forEach((line, i) => { ctx.strokeText(line, 256, top + i * lineHeight); ctx.fillText(line, 256, top + i * lineHeight); });
}
export function render(canvas, media, state, time = 0) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.save(); ctx.scale(canvas.width / 512, canvas.height / 512);
  const raw = rawLayer.getContext('2d'); raw.clearRect(0, 0, 512, 512); raw.save();
  const phase = time / 1.3 * Math.PI * 2;
  let angle = 0, dy = 0, scale = 1, dx = 0;
  if (state.motion === 'wiggle') angle = Math.sin(phase) * 0.13;
  if (state.motion === 'bob') dy = Math.sin(phase) * 18;
  if (state.motion === 'pulse') scale = 1 + Math.sin(phase) * 0.09;
  if (state.motion === 'shake') { dx = Math.sin(time * 61) * 10; dy = Math.cos(time * 53) * 5; }
  raw.translate(256 + state.x + dx, 256 + state.y + dy); raw.rotate(angle); raw.scale((state.mirror ? -1 : 1) * scale, scale);
  const factor = (state.fit === 'fill' ? Math.max(452 / media.width, 452 / media.height) : Math.min(452 / media.width, 452 / media.height)) * state.zoom;
  raw.drawImage(media.drawable(), -media.width * factor / 2, -media.height * factor / 2, media.width * factor, media.height * factor); raw.restore();
  const lc = layer.getContext('2d', { willReadFrequently: true }); lc.clearRect(0, 0, 512, 512); lc.drawImage(rawLayer, 0, 0);
  if (state.keyEnabled) cutColor(lc, state.keyColor, state.tolerance);
  if (state.shape !== 'original') {
    const mc = mask.getContext('2d'); mc.clearRect(0, 0, 512, 512); shape(mc, state.shape); mc.fill();
    lc.globalCompositeOperation = 'destination-in'; lc.drawImage(mask, 0, 0); lc.globalCompositeOperation = 'source-over';
  }
  if (state.background !== 'transparent') { ctx.fillStyle = state.background; ctx.fillRect(0, 0, 512, 512); }
  if (state.border > 0) {
    const oc = outline.getContext('2d'); oc.clearRect(0, 0, 512, 512);
    const steps = Math.max(16, state.border * 3);
    for (let i = 0; i < steps; i++) { const a = i / steps * Math.PI * 2; oc.drawImage(layer, Math.cos(a) * state.border, Math.sin(a) * state.border); }
    oc.globalCompositeOperation = 'source-in'; oc.fillStyle = '#ffffff'; oc.fillRect(0, 0, 512, 512); oc.globalCompositeOperation = 'source-over'; ctx.drawImage(outline, 0, 0);
  }
  ctx.drawImage(layer, 0, 0); caption(ctx, state); ctx.restore();
}
