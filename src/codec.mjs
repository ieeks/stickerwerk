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
export function gifWriter() {
  const gif = GIFEncoder();
  return {
    add(canvas, delay) {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      const palette = quantize(data, 256, { format: 'rgba4444', oneBitAlpha: true });
      const transparentIndex = palette.findIndex(color => color[3] === 0);
      const pixels = applyPalette(data, palette, 'rgba4444');
      gif.writeFrame(pixels, canvas.width, canvas.height, { palette, delay, repeat: 0, dispose: 2, transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex) });
    },
    finish() { gif.finish(); return new Blob([gif.bytes()], { type: 'image/gif' }); },
  };
}
export const finishWebP = (frames, size) => new Blob([animatedWebP(frames, size, size)], { type: 'image/webp' });
