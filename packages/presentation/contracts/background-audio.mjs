// Shared bounded WAV inspection. The upload service also runs this over the
// verified Blob bytes; a browser's measurement is only a proposed descriptor.
export const BACKGROUND_AUDIO_MAX_BYTES = 40 * 1024 * 1024;
export function measureBackgroundAudio(input) {
  const fail = () => { throw Error('Använd en fullständig okomprimerad WAV, mono/stereo, 8–96 kHz, 0,1 sekunder–10 minuter och högst 40 MB.'); };
  if (!(input instanceof Uint8Array) || input.byteLength < 44 || input.byteLength > BACKGROUND_AUDIO_MAX_BYTES) fail();
  const data = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const tag = at => String.fromCharCode(...input.subarray(at, at + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || data.getUint32(4, true) + 8 !== input.byteLength) fail();
  let format, dataBytes, offset = 12, chunks = 0;
  while (offset < input.byteLength) {
    if (++chunks > 4096 || offset + 8 > input.byteLength) fail();
    const kind = tag(offset), length = data.getUint32(offset + 4, true), start = offset + 8;
    if (start + length + length % 2 > input.byteLength) fail();
    if (kind === 'fmt ') {
      if (format || length < 16) fail();
      format = {codec:data.getUint16(start,true),channels:data.getUint16(start+2,true),sampleRate:data.getUint32(start+4,true),
        byteRate:data.getUint32(start+8,true),blockAlign:data.getUint16(start+12,true),bits:data.getUint16(start+14,true)};
    }
    if (kind === 'data') { if (dataBytes !== undefined) fail(); dataBytes = length; }
    offset = start + length + length % 2;
  }
  if (!format || ![1,3].includes(format.codec) || ![1,2].includes(format.channels)
    || format.sampleRate < 8000 || format.sampleRate > 96000 || ![16,24,32].includes(format.bits)
    || format.codec === 3 && format.bits !== 32 || dataBytes === undefined
    || format.blockAlign !== format.channels * format.bits / 8 || format.byteRate !== format.sampleRate * format.blockAlign
    || dataBytes % format.blockAlign) fail();
  const durationMs = dataBytes / format.byteRate * 1000;
  if (durationMs < 100 || durationMs > 600000) fail();
  return {durationMs,sampleRate:format.sampleRate,channels:format.channels};
}
