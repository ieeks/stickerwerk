import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGIF, decompressFrames } from 'gifuct-js';
import { gifRates, gifWriter } from '../src/codec.mjs';

for (const [level, fps] of Object.entries(gifRates)) {
  test(`GIF ${level} preserves timing, opaque black and transparency`, async () => {
    const data = new Uint8ClampedArray(16 * 16 * 4);
    const canvas = { width: 16, height: 16, getContext: () => ({ getImageData: () => ({ data }) }) };
    const writer = gifWriter(level);
    for (let i = 0; i < fps; i++) {
      data.set([0,0,0,255,255,0,0,255]);
      writer.add(canvas, 10 * (Math.round((i+1)*100/fps) - Math.round(i*100/fps)));
    }
    const frames = decompressFrames(parseGIF(await writer.finish().arrayBuffer()), true);
    assert.equal(frames.length, fps);
    assert.equal(frames.reduce((t, frame) => t + frame.delay, 0), 1000);
    assert.deepEqual([...frames[0].patch.slice(0,8)], [0,0,0,255,255,0,0,255]);
    assert.equal(frames[0].patch[11], 0);
  });
}
