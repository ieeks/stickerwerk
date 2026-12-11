import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createCanvas, ImageData } from '@napi-rs/canvas';
function canvas() {
  const c = createCanvas(512, 512);
  // Deliberately emulate a browser without native WebP encoding.
  c.toBlob = callback => callback(new Blob([c.toBuffer('image/png')], { type: 'image/png' }));
  return c;
}
globalThis.document = { createElement: tag => { assert.equal(tag, 'canvas'); return canvas(); } };
globalThis.ImageData = ImageData;
globalThis.WEBP_WASM = (await readFile(new URL('../node_modules/@jsquash/webp/codec/enc/webp_enc.wasm', import.meta.url))).toString('base64');
const { loadMedia, demoMedia } = await import('../src/media.mjs');
const { render } = await import('../src/render.mjs');
const { gifWriter, encodeWebP, finishWebP } = await import('../src/codec.mjs');
const settings = { zoom: 1, x: 0, y: 0, mirror: false, fit: 'contain', shape: 'original', border: 8, background: 'transparent', text: 'Passt scho.', textSize: 48, textPosition: 'bottom', textColor: '#ffffff', font: 'round', motion: 'none', speed: 1, keyEnabled: false, keyColor: '#ffffff', tolerance: 35 };
await mkdir('test-output', { recursive: true });
test('renderer produces transparent 512px art with caption and outline', async () => {
  const output = canvas(); render(output, demoMedia(), settings, 0);
  assert.equal(output.getContext('2d').getImageData(0, 0, 1, 1).data[3], 0);
  assert.equal(output.getContext('2d').getImageData(256, 200, 1, 1).data[3], 255);
  await writeFile('test-output/demo.png', output.toBuffer('image/png'));
});
test('bundled WASM encodes real WebP and animation with transparent replacement', async () => {
  const a = canvas(), b = canvas();
  a.getContext('2d').fillStyle = '#ff0000'; a.getContext('2d').fillRect(20, 20, 90, 90);
  b.getContext('2d').fillStyle = '#00ff00'; b.getContext('2d').fillRect(300, 300, 90, 90);
  const first = await encodeWebP(a, 0.8), second = await encodeWebP(b, 0.8);
  assert.equal(new TextDecoder().decode(first.slice(8, 12)), 'WEBP');
  const blob = finishWebP([{ bytes: first, duration: 100 }, { bytes: second, duration: 100 }], 512);
  await writeFile('test-output/animation.webp', new Uint8Array(await blob.arrayBuffer()));
});
test('GIF roundtrip composes frames and clears previous transparent pixels', async () => {
  const a = canvas(), b = canvas();
  a.getContext('2d').fillStyle = '#ff0000'; a.getContext('2d').fillRect(20, 20, 90, 90);
  b.getContext('2d').fillStyle = '#00ff00'; b.getContext('2d').fillRect(300, 300, 90, 90);
  const gif = gifWriter(); gif.add(a, 100); gif.add(b, 100); const blob = gif.finish();
  await writeFile('test-output/animation.gif', new Uint8Array(await blob.arrayBuffer()));
  const media = await loadMedia(new File([blob], 'test.gif', { type: 'image/gif' }));
  await media.prepare(0.05); assert.equal(media.drawable().getContext('2d').getImageData(30, 30, 1, 1).data[0], 255);
  await media.prepare(0.15); assert.equal(media.drawable().getContext('2d').getImageData(30, 30, 1, 1).data[3], 0);
  assert.equal(media.drawable().getContext('2d').getImageData(320, 320, 1, 1).data[1], 255);
  await media.prepare(0.05); assert.equal(media.drawable().getContext('2d').getImageData(320, 320, 1, 1).data[3], 0);
  media.dispose();
});
