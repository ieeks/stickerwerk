import webpFactory from '@jsquash/webp/codec/enc/webp_enc.js';
import { defaultOptions } from '@jsquash/webp/meta.js';
import gifenc from 'gifenc/dist/gifenc.js';
const { GIFEncoder, quantize, applyPalette } = gifenc;
import { animatedWebP } from './webp.mjs';

let encoder;
let nativeWebP;
export const tick = () => new Promise(resolve => setTimeout(resolve, 0));
export function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Bild konnte nicht exportiert werden.')), type, quality));
}
export async function encodeWebP(canvas, quality = 0.8) {
  if (nativeWebP !== false) {
    const blob = await canvasBlob(canvas, 'image/webp', quality);
    nativeWebP = blob.type === 'image/webp';
    if (nativeWebP) return new Uint8Array(await blob.arrayBuffer());
  }
  // Safari versions without canvas WebP encoding use the bundled libwebp WASM.
  // The binary is embedded by build.mjs; there are no CDN requests.
  encoder ??= webpFactory({
    wasmBinary: Uint8Array.from(atob(WEBP_WASM), c => c.charCodeAt(0)),
    // Emscripten otherwise resolves a file URL before checking wasmBinary.
    // Inline scripts have no import.meta URL; all bytes are already embedded.
    locateFile: filename => filename,
  });
  const module = await encoder;
  const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const result = module.encode(rgba.data, canvas.width, canvas.height, { ...defaultOptions, quality: quality * 100, method: 3 });
  if (!result) throw new Error('WebP-Export fehlgeschlagen.');
  return new Uint8Array(result);
}
// Build the palette from opaque pixels only. Bound the sample count because
// the pairwise quantizer gets expensive on photographs with many colours.
function ditherFrame(data, width, maximum) {
  const count = data.length / 4;
  let opaque = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] >= 128) opaque++;
  const transparent = opaque < count;
  const samples = Math.min(opaque, maximum ? 12289 : 6143);
  const rgba = new Uint8Array(samples * 4);
  let balance = 0, dest = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    balance += samples;
    if (balance < opaque) continue;
    balance -= opaque;
    rgba[dest++] = data[i]; rgba[dest++] = data[i + 1]; rgba[dest++] = data[i + 2]; rgba[dest++] = 255;
  }
  const palette = opaque ? quantize(rgba, transparent ? 255 : 256, { format: 'rgb565' }) : [[0, 0, 0]];
  const transparentIndex = transparent ? palette.length : -1;
  const pixels = new Uint8Array(count);
  const cache = new Uint16Array(maximum ? 262144 : 65536);
  // Floyd–Steinberg diffusion, with a gentler setting for smaller GIFs.
  const scale = (maximum ? 1 : 0.75) / 16;
  const stride = (width + 2) * 3;
  let row = new Float32Array(stride), next = new Float32Array(stride);
  const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
  for (let p = 0; p < count; p++) {
    const x = p % width, k = (x + 1) * 3, i = p * 4;
    if (!x) { const swap = row; row = next; next = swap; next.fill(0); }
    if (data[i + 3] < 128) { pixels[p] = transparentIndex; continue; }
    const r = clamp(data[i] + row[k]), g = clamp(data[i + 1] + row[k + 1]), b = clamp(data[i + 2] + row[k + 2]);
    const key = maximum ? (r >> 2) << 12 | (g >> 2) << 6 | b >> 2 : (r >> 3) << 11 | (g >> 2) << 5 | b >> 3;
    let index = cache[key] - 1;
    if (index < 0) {
      let best = Infinity;
      for (let j = 0; j < palette.length; j++) {
        const c = palette[j];
        const distance = 2 * (r-c[0])**2 + 3 * (g-c[1])**2 + (b-c[2])**2;
        if (distance < best) { best = distance; index = j; if (!best) break; }
      }
      cache[key] = index + 1;
    }
    pixels[p] = index;
    for (let c = 0; c < 3; c++) {
      const error = ((c === 0 ? r : c === 1 ? g : b) - palette[index][c]) * scale;
      row[k+c+3] += error * 7; next[k+c-3] += error * 3;
      next[k+c] += error * 5; next[k+c+3] += error;
    }
  }
  if (transparent) palette.push([0, 0, 0]);
  return { palette, pixels, transparentIndex };
}

function compactFrame(data) {
  const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
  return { palette, transparentIndex: palette.findIndex(color => color[3] === 0), pixels: applyPalette(data, palette, 'rgba4444') };
}

export const gifRates = { compact: 12, high: 20, maximum: 25 };
export function gifWriter(level = 'high') {
  const gif = GIFEncoder();
  return {
    add(canvas, delay) {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      const { palette, pixels, transparentIndex } = level === 'compact'
        ? compactFrame(data) : ditherFrame(data, canvas.width, level === 'maximum');
      gif.writeFrame(pixels, canvas.width, canvas.height, { palette, delay, repeat: 0, dispose: 2, transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex) });
    },
    finish() { gif.finish(); return new Blob([gif.bytes()], { type: 'image/gif' }); },
  };
}
export const finishWebP = (frames, size) => new Blob([animatedWebP(frames, size, size)], { type: 'image/webp' });
