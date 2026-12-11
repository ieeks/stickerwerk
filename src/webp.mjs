// Full-canvas animation muxer following Google's WebP RIFF specification.
// Every frame replaces the canvas (no blend), so transparent pixels never trail.
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
const le = (value, n) => Uint8Array.from({ length: n }, (_, i) => (value >>> (i * 8)) & 255);
export function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
}
function chunk(name, data) {
  return concat([ascii(name), le(data.length, 4), data, new Uint8Array(data.length % 2)]);
}
export function frameChunks(bytes) {
  if (new TextDecoder().decode(bytes.slice(0, 4)) !== 'RIFF' || new TextDecoder().decode(bytes.slice(8, 12)) !== 'WEBP') {
    throw new Error('Der Browser hat kein gültiges WebP erzeugt.');
  }
  const data = [];
  for (let p = 12; p + 8 <= bytes.length;) {
    const name = new TextDecoder().decode(bytes.slice(p, p + 4));
    const size = new DataView(bytes.buffer, bytes.byteOffset + p + 4, 4).getUint32(0, true);
    if (p + 8 + size > bytes.length) throw new Error('Unvollständiges WebP.');
    if (['VP8 ', 'VP8L', 'ALPH'].includes(name)) data.push(bytes.slice(p, p + 8 + size + size % 2));
    p += 8 + size + size % 2;
  }
  if (!data.length) throw new Error('WebP enthält keine Bilddaten.');
  return concat(data);
}
export function animatedWebP(frames, width, height) {
  if (!frames.length || width < 1 || height < 1 || width > 16384 || height > 16384) throw new Error('Ungültige Animation.');
  const parts = [
    chunk('VP8X', concat([new Uint8Array([0x12, 0, 0, 0]), le(width - 1, 3), le(height - 1, 3)])),
    chunk('ANIM', new Uint8Array(6)),
  ];
  for (const frame of frames) {
    const ms = Math.max(8, Math.min(0xffffff, Math.round(frame.duration)));
    const header = concat([le(0, 3), le(0, 3), le(width - 1, 3), le(height - 1, 3), le(ms, 3), new Uint8Array([2])]);
    parts.push(chunk('ANMF', concat([header, frameChunks(frame.bytes)])));
  }
  const body = concat([ascii('WEBP'), ...parts]);
  return concat([ascii('RIFF'), le(body.length, 4), body]);
}
