import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createContext, Script } from 'node:vm';
import { build } from 'esbuild';
import { createCanvas, loadImage } from '@napi-rs/canvas';

test('inline browser bundle exports WebP without native encoding, a module URL or network', async () => {
  const wasm = await readFile(new URL('../node_modules/@jsquash/webp/codec/enc/webp_enc.wasm', import.meta.url));
  // Match the production inline IIFE, including its absent import.meta URL.
  // Unlike the existing codec tests, this has a browser global and no process.
  const bundle = await build({
    entryPoints: ['src/codec.mjs'], bundle: true, format: 'iife',
    globalName: 'StickerCodecs', minify: true, target: ['safari16', 'chrome100', 'firefox110'],
    write: false, define: { WEBP_WASM: JSON.stringify(wasm.toString('base64')), 'import.meta.url': '""' },
  });
  let requests = 0;
  const context = createContext({
    window: {}, document: { currentScript: { src: '' } },
    URL, WebAssembly, Blob, atob, TextEncoder, TextDecoder, console, performance, setTimeout, clearTimeout,
    ArrayBuffer, DataView, Uint8Array, Uint8ClampedArray, Int8Array,
    Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array,
    fetch() { requests++; throw new Error('The embedded encoder must not fetch files.'); },
    XMLHttpRequest: class { constructor() { requests++; throw new Error('No external WASM file.'); } },
  });
  new Script(bundle.outputFiles[0].text, { filename: 'stickerwerk-inline.js' }).runInContext(context);
  assert.equal(context.process, undefined);
  const canvas = createCanvas(512, 512), ctx = canvas.getContext('2d');
  // Safari's unsupported image/webp request falls back to image/png.
  canvas.toBlob = callback => callback(new Blob([canvas.toBuffer('image/png')], { type: 'image/png' }));
  ctx.fillStyle = '#ff0000'; ctx.fillRect(20, 20, 90, 90);
  const first = await context.StickerCodecs.encodeWebP(canvas, 0.8);
  const decoded = await loadImage(Buffer.from(first));
  assert.equal(decoded.width, 512); assert.equal(decoded.height, 512);
  const checked = createCanvas(512, 512), dc = checked.getContext('2d'); dc.drawImage(decoded, 0, 0);
  assert.ok(dc.getImageData(30, 30, 1, 1).data[0] > 240);
  assert.equal(dc.getImageData(400, 400, 1, 1).data[3], 0);
  ctx.clearRect(0, 0, 512, 512); ctx.fillStyle = '#00ff00'; ctx.fillRect(300, 300, 90, 90);
  const second = await context.StickerCodecs.encodeWebP(canvas, 0.8);
  const animation = context.StickerCodecs.finishWebP([{ bytes: first, duration: 100 }, { bytes: second, duration: 100 }], 512);
  assert.equal(animation.type, 'image/webp');
  await mkdir('test-output', { recursive: true });
  await writeFile('test-output/browser-bundle.webp', new Uint8Array(await animation.arrayBuffer()));
  assert.equal(requests, 0);
});
