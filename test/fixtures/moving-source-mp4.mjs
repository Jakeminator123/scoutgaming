// A minimal H.264 MP4 container (one video track, CFR 24 fps, B-frame reorder) that readMovingSourceSamples
// accepts. Sample payloads are [frame, 7, 9]; tests decode them with a fake VideoDecoder.
const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32BE(value); return b; };
export const box = (name, ...data) => { const b = Buffer.concat(data); return Buffer.concat([u32(b.length + 8), Buffer.from(name), b]); };
const table = (name, rows) => box(name, u32(0), u32(rows.length), ...rows.flat().map(u32));

// Decode order of a clip with B-frames throughout, as the deal clips have (I, then P before the B-frames it closes:
// 0, 4,2,1,3, 8,6,5,7, ...).
export function bFrameOrder(count) {
  const order = [0];
  for (let a = 1; a < count; a += 4) {
    const b = Math.min(a + 3, count - 1), group = [b];
    if (b - a >= 2) group.push(a + 1); if (b > a) group.push(a); if (b - a === 3) group.push(a + 2);
    order.push(...group);
  }
  return order;
}

export function movingSourceMp4({count = 80, reordered = true, bFrames = false, width = 320, height = 240} = {}) {
  const order = bFrames ? bFrameOrder(count) : Array.from({length: count}, (_, i) => i);
  if (!bFrames && reordered && count >= 5) order.splice(0, 5, 0, 4, 2, 1, 3);
  const tkhd = Buffer.alloc(84); [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].forEach((v, i) => tkhd.writeUInt32BE(v, 40 + i * 4));
  tkhd.writeUInt32BE(width * 65536, 76); tkhd.writeUInt32BE(height * 65536, 80);
  const mdhd = Buffer.alloc(20); mdhd.writeUInt32BE(12288, 12);
  const mvhd = Buffer.alloc(20); mvhd.writeUInt32BE(1000, 12);
  const hdlr = Buffer.alloc(12); hdlr.write('vide', 8);
  const avc = Buffer.alloc(78); avc.writeUInt16BE(width, 24); avc.writeUInt16BE(height, 26);
  const payload = Buffer.concat(order.map(frame => Buffer.from([frame, 7, 9])));
  return Buffer.concat([box('mdat', payload), box('moov', box('mvhd', mvhd), box('trak', box('tkhd', tkhd),
    box('edts', box('elst', u32(0), u32(1), u32(Math.round(count * 1000 / 24)), u32(1024), u32(0x10000))),
    box('mdia', box('mdhd', mdhd), box('hdlr', hdlr), box('minf', box('stbl',
      box('stsd', u32(0), u32(1), box('avc1', avc, box('avcC', Buffer.from([1, 100, 0, 50, 255, 225, 0])))),
      box('stsz', u32(0), u32(3), u32(count)), table('stts', [[count, 512]]),
      table('ctts', order.map((frame, i) => [1, (frame - i + 2) * 512])),
      table('stsc', [[1, count, 1]]), table('stco', [[8]]), table('stss', [[1]]))))))]);
}
