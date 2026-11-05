// Mätning i webbläsaren före en uppladdning: sha256 över hela filen, mått för bilder och video, och
// för video bildtakt, antal rutor (paket), längd och om ljud finns. Video och ljud läses med
// mediabunny (samma version som Studio), som bara laddas när en sådan fil mäts. Servern litar inte
// på mätningen: den kontrollerar själv storlek, sha256 och första byten, och märker posten
// measuredBy: 'client' tills ffprobe har mätt filen.
export type ClientMeasurement = {
  sha256: string; size: number; contentType: string;
  width: number | null; height: number | null; fps: number | null; frames: number | null; durationMs: number | null; hasAudio: boolean | null;
};

export async function sha256Hex(file: Blob): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function imageSize(file: Blob) {
  const bitmap = await createImageBitmap(file);
  try { return { width: bitmap.width, height: bitmap.height }; } finally { bitmap.close(); }
}

async function mediaFacts(file: Blob, video: boolean) {
  const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const durationMs = Math.round((await input.computeDuration()) * 1000);
    const audio = await input.getPrimaryAudioTrack();
    if (!video) return { width: null, height: null, fps: null, frames: null, durationMs, hasAudio: Boolean(audio) };
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('Filen har inget videospår.');
    const stats = await track.computePacketStats();
    return {
      width: track.displayWidth, height: track.displayHeight, frames: stats.packetCount,
      fps: Math.round(stats.averagePacketRate * 1000) / 1000, durationMs, hasAudio: Boolean(audio),
    };
  } finally { input.dispose(); }
}

export async function measureInBrowser(file: File, contentType: string): Promise<ClientMeasurement> {
  const sha256 = await sha256Hex(file);
  const family = contentType.split('/')[0];
  const none = { width: null, height: null, fps: null, frames: null, durationMs: null, hasAudio: null };
  const facts = family === 'image' ? { ...none, ...(await imageSize(file)) }
    : family === 'video' ? await mediaFacts(file, true)
      : family === 'audio' ? await mediaFacts(file, false)
        : none;
  return { sha256, size: file.size, contentType, ...facts };
}
