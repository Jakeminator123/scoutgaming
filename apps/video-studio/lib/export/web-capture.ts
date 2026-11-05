// Webbläsardelen av exporten (README §7): flikfångst med Region Capture (getDisplayMedia med
// preferCurrentTab, CropTarget och cropTo), bilderna med MediaStreamTrackProcessor, H.264 med
// WebCodecs, MP4 med mediabunny och talet som AAC-spår ur Web Audio. Allt finns bara i Chrome och
// Edge på dator; checkWebExportSupport säger vad som saknas. Ingen MediaRecorder och ingen webm.
// Rena beslut (plan, märke, layout, kö, tidsstämplar) ligger i web.mjs.
import {
  AUDIO_BITRATE, AUDIO_RATE, KEYFRAME_SECONDS, STAMP_BLOCKS, audioLength, audioSchedule, frameRegions, readStamp, videoBitrate,
  type AudioSegment, type CaptureLayout, type FramePlan, type Rect,
} from './web.mjs';

type CropTargetApi = { fromElement(element: Element): Promise<unknown> };
type CroppableTrack = MediaStreamTrack & { cropTo?: (target: unknown) => Promise<void> };
type TrackProcessor = new (init: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<VideoFrame> };
const api = () => globalThis as unknown as { CropTarget?: CropTargetApi; MediaStreamTrackProcessor?: TrackProcessor };

export type WebExportSupport = { ok: boolean; missing: string[]; audio: boolean };

/** Vad webbläsaren saknar för exporten (tom lista = allt finns) och om AAC-ljud kan kodas. */
export async function checkWebExportSupport({ width, height, fps }: { width: number; height: number; fps: number }): Promise<WebExportSupport> {
  const missing: string[] = [];
  if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getDisplayMedia !== 'function') missing.push('delning av fliken (getDisplayMedia)');
  if (typeof api().CropTarget?.fromElement !== 'function') missing.push('beskärning av fliken (Region Capture)');
  if (typeof api().MediaStreamTrackProcessor !== 'function') missing.push('bildrutor ur fliken (MediaStreamTrackProcessor)');
  let audio = false;
  if (typeof VideoEncoder === 'undefined') missing.push('videokodning (WebCodecs)');
  else {
    const { canEncodeVideo, canEncodeAudio } = await import('mediabunny');
    if (!(await canEncodeVideo('avc', { width, height, bitrate: videoBitrate(width, height, fps), frameRate: fps }).catch(() => false))) missing.push(`H.264-kodning i ${width}×${height}`);
    audio = typeof AudioEncoder !== 'undefined' && typeof OfflineAudioContext !== 'undefined'
      && await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: AUDIO_RATE, bitrate: AUDIO_BITRATE }).catch(() => false);
  }
  return { ok: missing.length === 0, missing, audio };
}

/** Ber om att få dela den här fliken (Chrome visar en fråga; användaren väljer Dela). */
export async function requestTabCapture(): Promise<{ stream: MediaStream; track: MediaStreamTrack }> {
  const options = {
    // Fångsten skickar bara en bild när något ändras och högst frameRate gånger per sekund; en ändring
    // som kommer för tätt efter förra bilden tappas. 60 ger marginal mellan scenens sista ändring och märket.
    video: { displaySurface: 'browser', frameRate: { ideal: 60, max: 60 } },
    audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude', systemAudio: 'exclude',
  } as DisplayMediaStreamOptions;
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getDisplayMedia(options); }
  catch (cause) {
    const name = (cause as DOMException)?.name;
    throw new Error(name === 'NotAllowedError' ? 'Fliken delades inte. Exporten behöver att du väljer Dela för den här fliken.' : `Fliken kunde inte delas (${name ?? 'okänt fel'}).`);
  }
  const track = stream.getVideoTracks()[0];
  const surface = (track?.getSettings() as MediaTrackSettings & { displaySurface?: string })?.displaySurface;
  if (!track || (surface && surface !== 'browser')) {
    for (const each of stream.getTracks()) each.stop();
    throw new Error('Välj den här fliken, inte ett fönster eller en skärm.');
  }
  return { stream, track };
}

/** Beskär fångsten till elementet (scenen och märket). Fungerar bara när fliken som delas är den här. */
export async function cropTrackTo(track: MediaStreamTrack, element: Element) {
  try {
    const target = await api().CropTarget!.fromElement(element);
    await (track as CroppableTrack).cropTo!(target);
  } catch {
    throw new Error('Fångsten kunde inte beskäras till scenen. Dela den här fliken, inte en annan flik.');
  }
}

/** Läser rutmärket ur en fångad bild: märkets band ritas ned till ett block per bildpunkt. */
export function createStampReader(layout: () => CaptureLayout) {
  const canvas = new OffscreenCanvas(STAMP_BLOCKS, 1);
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
  const levels = new Array<number>(STAMP_BLOCKS);
  const reader = {
    lastShape: null as string | null,
    /** Senast lästa bild (mått, blockens ljushet och märket), för felsökning när en ruta uteblir. */
    last: null as { width: number; height: number; levels: number[]; stamp: number | null } | null,
    read(frame: VideoFrame): number | null {
      let stamp: Rect;
      try { stamp = frameRegions({ frameWidth: frame.displayWidth, frameHeight: frame.displayHeight, layout: layout() }).stamp; reader.lastShape = null; }
      catch (cause) { reader.lastShape = cause instanceof Error ? cause.message : String(cause); return null; }
      context.drawImage(frame, stamp.x, stamp.y, stamp.width, stamp.height, 0, 0, STAMP_BLOCKS, 1);
      const data = context.getImageData(0, 0, STAMP_BLOCKS, 1).data;
      for (let i = 0; i < STAMP_BLOCKS; i++) levels[i] = 0.2126 * data[4 * i] + 0.7152 * data[4 * i + 1] + 0.0722 * data[4 * i + 2];
      const value = readStamp(levels);
      reader.last = { width: frame.displayWidth, height: frame.displayHeight, levels: levels.map(Math.round), stamp: value };
      return value;
    },
  };
  return reader;
}

/** Läser bilder ur spåret tills stop() eller spårets slut; varje bild lämnas till onFrame (som äger den). */
export function pumpFrames(track: MediaStreamTrack, onFrame: (frame: VideoFrame) => void, onEnd: (error: Error | null) => void) {
  const Processor = api().MediaStreamTrackProcessor!;
  const reader = new Processor({ track, maxBufferSize: 2 }).readable.getReader();
  let stopped = false;
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (stopped) { value.close(); continue; }
        onFrame(value);
      }
      if (!stopped) onEnd(new Error('Delningen av fliken stoppades.'));
    } catch (cause) { if (!stopped) onEnd(cause instanceof Error ? cause : new Error(String(cause))); }
  })();
  return { stop() { stopped = true; void reader.cancel().catch(() => {}); } };
}

export type SpeechResult = { buffer: AudioBuffer | null; segments: AudioSegment[]; warnings: string[] };

/**
 * Talets ljudspår: varje tal-klipp hämtas, avkodas (omsamplat till 48 kHz) och läggs i sitt läge, utan
 * normalisering, i exakt videons längd (som adelay/amix/apad lokalt). Mono hamnar i båda kanalerna
 * med full nivå. Ett klipp utan ljudström blir tyst med en varning för tal.
 */
export async function renderSpeech(segments: AudioSegment[], { plan, url, fetchImpl = fetch }: { plan: FramePlan; url: (path: string) => string; fetchImpl?: typeof fetch }): Promise<SpeechResult> {
  const warnings: string[] = [];
  if (!segments.length) return { buffer: null, segments: [], warnings };
  const context = new OfflineAudioContext({ numberOfChannels: 2, length: audioLength(plan), sampleRate: AUDIO_RATE });
  const decoded = new Map<string, AudioBuffer | null>(), warned = new Set<string>();
  for (const path of new Set(segments.map(segment => segment.path))) {
    try {
      const response = await fetchImpl(url(path), { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      decoded.set(path, await context.decodeAudioData(await response.arrayBuffer()).catch(() => null));
    } catch (cause) {
      decoded.set(path, null); warned.add(path);
      warnings.push(`audio-missing: ${path} kunde inte hämtas (${cause instanceof Error ? cause.message : cause}); steget blir tyst.`);
    }
  }
  const kept = segments.filter(segment => {
    if (decoded.get(segment.path)) return true;
    if (segment.slot.startsWith('speak.') && !warned.has(segment.path)) { warned.add(segment.path); warnings.push(`audio-none: ${segment.path} har ingen ljudström.`); }
    return false;
  });
  if (!kept.length) return { buffer: null, segments: [], warnings };
  for (const step of audioSchedule(kept, path => decoded.get(path)!.duration)) {
    const source = context.createBufferSource();
    source.buffer = decoded.get(step.path)!;
    if (step.loop) { source.loop = true; source.loopStart = 0; source.loopEnd = source.buffer.duration; }
    source.connect(context.destination);
    source.start(step.when, step.offset, step.duration);
  }
  const buffer = await context.startRendering();
  return { buffer, segments: kept.map(segment => ({ ...segment, channels: decoded.get(segment.path)!.numberOfChannels })), warnings };
}

export type Mp4Writer = {
  addFrame(frame: VideoFrame, region: Rect, at: { timestamp: number; duration: number }): Promise<void>;
  finish(): Promise<{ bytes: ArrayBuffer; encoder: Record<string, unknown> }>;
  cancel(): Promise<void>;
};

/**
 * MP4 med mediabunny: H.264 (WebCodecs, 4:2:0) i utdatans mått, nyckelruta varannan sekund, och talet
 * som AAC 48 kHz stereo när det finns. Moov först (fastStart in-memory, som +faststart lokalt).
 * Varje fångad bild ritas in i utdatans duk (scenens rektangel, skalad om fångsten är mindre) och
 * får exportens egen tidsstämpel.
 */
export async function createMp4Writer({ width, height, fps, audio }: { width: number; height: number; fps: number; audio: AudioBuffer | null }): Promise<Mp4Writer> {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource } = await import('mediabunny');
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false })!;
  context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  let videoConfig: VideoEncoderConfig | null = null, audioConfig: AudioEncoderConfig | null = null;
  const bitrate = videoBitrate(width, height, fps);
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: KEYFRAME_SECONDS, latencyMode: 'quality', onEncoderConfig: config => { videoConfig = config; } });
  output.addVideoTrack(video, { frameRate: fps });
  const sound = audio ? new AudioBufferSource({ codec: 'aac', bitrate: AUDIO_BITRATE, onEncoderConfig: config => { audioConfig = config; } }) : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();
  if (sound && audio) { await sound.add(audio); sound.close(); }
  return {
    async addFrame(frame, region, at) {
      try { context.drawImage(frame, region.x, region.y, region.width, region.height, 0, 0, width, height); }
      finally { frame.close(); }
      await video.add(at.timestamp, at.duration);
    },
    async finish() {
      await output.finalize();
      if (!target.buffer) throw new Error('MP4-filen blev tom.');
      const summary = (config: VideoEncoderConfig | AudioEncoderConfig | null) => config && JSON.parse(JSON.stringify(config, (key, value) => (key === 'description' ? undefined : value)));
      return {
        bytes: target.buffer,
        encoder: {
          api: 'WebCodecs', muxer: 'mediabunny Mp4OutputFormat (fastStart in-memory)',
          video: { ...summary(videoConfig), bitrate, keyFrameIntervalSec: KEYFRAME_SECONDS },
          audio: audio ? { ...summary(audioConfig), bitrate: AUDIO_BITRATE } : null,
        },
      };
    },
    async cancel() { await output.cancel().catch(() => {}); },
  };
}

/** ffprobe-lika fakta om den färdiga filen, mätta med mediabunny: codec, mått, bildtakt, rutor och ljud. */
export async function probeMp4(file: Blob) {
  const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const durationSec = await input.computeDuration();
    const video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack();
    const stats = video ? await video.computePacketStats() : null;
    return {
      format: { name: 'mp4', durationSec, size: file.size },
      video: video && stats ? { codec: video.codec, codecString: await video.getCodecParameterString(), width: video.displayWidth, height: video.displayHeight, fps: Math.round(stats.averagePacketRate * 1000) / 1000, frames: stats.packetCount } : null,
      audio: audio ? { codec: audio.codec, codecString: await audio.getCodecParameterString(), sampleRate: audio.sampleRate, channels: audio.numberOfChannels, durationSec: await audio.computeDuration() } : null,
    };
  } finally { input.dispose(); }
}
