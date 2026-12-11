import test from 'node:test';
import assert from 'node:assert/strict';
import { animatedWebP, frameChunks } from '../src/webp.mjs';
const still = Uint8Array.from(Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64'));
test('animation retains total frame timing and uses full-canvas replacement', () => {
  const output = animatedWebP([{ bytes: still, duration: 83 }, { bytes: still, duration: 84 }], 512, 512);
  const view = new DataView(output.buffer); assert.equal(view.getUint32(4, true), output.length - 8);
  let offset = 12; const durations = [];
  while (offset + 8 <= output.length) {
    const tag = new TextDecoder().decode(output.slice(offset, offset + 4)); const len = view.getUint32(offset + 4, true);
    if (tag === 'ANMF') { const data = output.slice(offset + 8); durations.push(data[12] + data[13] * 256 + data[14] * 65536); assert.equal(data[15], 2); }
    offset += 8 + len + len % 2;
  }
  assert.equal(offset, output.length); assert.deepEqual(durations, [83, 84]);
});
test('invalid input cannot be labelled as WebP', () => {
  assert.throws(() => frameChunks(new Uint8Array([1, 2, 3])));
  assert.throws(() => animatedWebP([], 512, 512));
});
