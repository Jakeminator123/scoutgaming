// Emil 28 Oct: Astrid 2.0's clips (and Paow's, 10 Nov) also come in three smaller formats beside the crf 16 originals (v2/, idle-v2/,
// repliker/ stay as they are: the server reads them, and they are the source the formats are made from):
//   <dir>-av1/   AV1  crf 38   ~7 % of the original
//   <dir>-hevc/  HEVC crf 26   ~11 %
//   <dir>-h264/  H.264 crf 23  ~35 %, plays everywhere
//   <dir>-vp9/   VP9  crf 36   ~10 % (Emil 26 Nov: a computer or an Android without AV1 in hardware got H.264, 3x the
//                bytes; VP9 is a third of it at almost the same picture, VMAF 93.6 against 94.9, and in hardware on
//                nearly every GPU since 2016, croupier-consult/natsim/RAPPORT.md A1)
// Same 1080x1920 frames, same file names, same frame counts, so card tracks, lip-sync maps and take names are unchanged.
// The page picks one format per visit, the best its device decodes in hardware (MediaCapabilities powerEfficient; a
// software AV1 decoder at Turbo's 60 frames a second would heat a phone), and every clip URL is rewritten only where it is
// fetched or played: the rest of the game keeps the original URLs. Made with metodik publicera-format.sh,
// MEDIAOPTIMERING.md. ?format=av1|hevc|vp9|h264|orig picks one by hand (QA).
const DIRS = /^((?:https?:\/\/[^/]+)?\/media\/dealers\/(?:astrid2|paow)\/)(v2|idle-v2|repliker)\//;
const PROBES = [
  ['av1', 'video/mp4; codecs="av01.0.08M.08"'],
  ['hevc', 'video/mp4; codecs="hvc1.1.6.L120.90"'],
  ['vp9', 'video/mp4; codecs="vp09.00.41.08"'],
];
const KEY = 'clipFormat';
let format = 'h264';
// Emil 10 Nov: HEVC only on Apple devices (Safari, iPhone, iPad, a Mac). On a Windows laptop with AMD graphics, Chrome's
// HEVC decoding in hardware reset the GPU driver every few seconds (DXGI_ERROR_DEVICE_RESET after AMD's video processor
// failed), six times in a minute, and Chrome then turned WebGL off: the dealer vanished. Elsewhere AV1 where the device
// decodes it in hardware, else H.264, which every device plays.
// Emil 26 Nov: VP9 before H.264 off Apple (Safari's VP9 is not in every iPhone; Apple has HEVC): in hardware, or on a
// computer in software too (2.6 ms a frame on one core, less than H.264's 4.4); a phone without it in hardware gets H.264.
const mobile = (() => { try { const n = globalThis.navigator; return n?.userAgentData?.mobile ?? /Android|Mobi/.test(n?.userAgent ?? ''); } catch { return false; } })();
const apple = (() => { try { const n = globalThis.navigator; return /iPhone|iPad|iPod|Mac/.test(n?.platform ?? '') || /iPhone|iPad|iPod|Macintosh/.test(n?.userAgent ?? ''); } catch { return false; } })();
const allowed = name => (name !== 'hevc' || apple) && (name !== 'vp9' || !apple);

// Emil 26 Nov 2026 (through Kevin: "något format som skulle vara bättre för lägre internetuppkoppling"): the live dealers'
// builds too. Beside a build's played folder ck/ there may be ck-av1/, ck-hevc/ and ck-h264/ (same clip names, same
// 1088x3840 frames with the matte in the lower half, same frame counts; kontroll/make-formats.py), about 20 %, 28 % and
// 37 % of the originals. ck/formats.json names the formats whose EVERY clip is there; it is read once per visit for the
// dealers this server plays live (LOCAL_LIVE, /local-dealers.js). A build without that file, or a format it does not name,
// plays its originals as before. Only the clips: the rest still and the folder's own files stay in ck/.
const LIVE = /^((?:https?:\/\/[^/]+)?\/media\/dealers\/([a-z0-9-]+)\/(live-[0-9]+-[0-9]+)\/ck)\/(?=[^/?#]+\.mp4(?:[?#]|$))/;
const LIVE_KEY = 'clipFormatLive';
// their clips are AV1 level 5.0 and HEVC level 5.0 (twice as tall as Paow's, level 4.0): the device is asked about that
const LIVE_PROBES = [
  ['av1', 'video/mp4; codecs="av01.0.12M.08"'],
  ['hevc', 'video/mp4; codecs="hvc1.1.6.L150.90"'],
];
const liveFormats = new Map();   // "<dealer>/<build>" -> the formats that build has
let liveFormat = 'h264';
const liveBuilds = (async () => {
  await Promise.all(Object.entries(globalThis.LOCAL_LIVE ?? {}).filter(([, l]) => l?.ck && l?.dir).map(async ([id, l]) => {
    try {
      const r = await fetch(`/media/dealers/${id}/${l.dir}/ck/formats.json?v=${l.v ?? 0}`, { cache: 'no-cache' });
      const j = r.ok ? await r.json() : null;
      if (Array.isArray(j?.formats)) liveFormats.set(`${id}/${l.dir}`, new Set(j.formats.filter(f => f === 'av1' || f === 'hevc' || f === 'h264')));
    } catch {}
  }));
})();

async function probe() {
  try {
    const asked = new URLSearchParams(location.search).get('format');
    if (['av1', 'hevc', 'vp9', 'h264', 'orig'].includes(asked)) return asked;
    const kept = sessionStorage.getItem(KEY);
    if (kept && allowed(kept)) return kept;   // a tab that picked HEVC before 10 Nov off Apple probes again
  } catch {}
  const mc = globalThis.navigator?.mediaCapabilities;
  if (!mc?.decodingInfo) return 'h264';
  // asked all at once: the first answer of a visit takes the browser's media process ~0.65 s to give (measured on a
  // Windows laptop), so one after the other they did not fit in the time below and every such computer got H.264
  const answers = await Promise.all(PROBES.filter(([name]) => allowed(name)).map(([name, contentType]) =>
    mc.decodingInfo({ type: 'file', video: { contentType, width: 1080, height: 1920, bitrate: 2_000_000, framerate: 60 } }).then(r => [name, r], () => [name, null])));
  for (const [name, r] of answers) if (r?.supported && (r.powerEfficient || (name === 'vp9' && !mobile))) return name;
  return 'h264';
}

// The live builds' own question to the device: their frame size and codec levels; ?format= and a kept choice as above
// (they have no VP9 folders: AV1, HEVC on Apple, else H.264).
async function probeLive() {
  try {
    const asked = new URLSearchParams(location.search).get('format');
    if (['av1', 'hevc', 'h264', 'orig'].includes(asked)) return asked;
    const kept = sessionStorage.getItem(LIVE_KEY);
    if (kept && kept !== 'vp9' && allowed(kept)) return kept;
  } catch {}
  const mc = globalThis.navigator?.mediaCapabilities;
  if (!mc?.decodingInfo) return 'h264';
  const answers = await Promise.all(LIVE_PROBES.filter(([name]) => allowed(name)).map(([name, contentType]) =>
    mc.decodingInfo({ type: 'file', video: { contentType, width: 1088, height: 3840, bitrate: 3_000_000, framerate: 30 } }).then(r => [name, r], () => [name, null])));
  for (const [name, r] of answers) if (r?.supported && r.powerEfficient) return name;
  return 'h264';
}

/** Resolves once the visit's format is known (at most 2 s; H.264 if the browser does not answer in time). Where this
 *  server plays live dealers, also once their builds' formats.json are read (a few hundred bytes, within the same 2 s). */
// Emil 26 Nov: 2 s, not 0.4: the clips are fetched behind the loading screen, which is up for longer than that anyway
const within = (p, ms, otherwise) => Promise.race([p, new Promise(ok => setTimeout(() => ok(otherwise), ms))]);
export const clipFormatReady = Promise.all([Promise.race([probe(), new Promise(ok => setTimeout(() => ok('h264'), 2000))]), within(probeLive(), 2000, 'h264'), within(liveBuilds, 2000, null)]).then(([f, lf]) => {
  format = f; liveFormat = lf;
  try { sessionStorage.setItem(KEY, f); sessionStorage.setItem(LIVE_KEY, lf); } catch {}
  return f;
});

export const clipFormat = () => format;

/** The URL to fetch or play for a clip: its file in the visit's format folder (other dealers' clips unchanged). */
export const formatUrl = (u, f) => {
  if (typeof u !== 'string') return u;
  const m = LIVE.exec(u);
  if (m) { const lf = f === 'vp9' ? 'h264' : f ?? liveFormat; return lf !== 'orig' && liveFormats.get(`${m[2]}/${m[3]}`)?.has(lf) ? u.replace(LIVE, `$1-${lf}/`) : u; }
  const of = f ?? format;
  return of !== 'orig' ? u.replace(DIRS, `$1$2-${of}/`) : u;
};

/** A clip in this format failed to decode: the rest of the visit (and a reload) plays H.264. */
export function clipFormatFailed() {
  const small = x => x !== 'h264' && x !== 'orig';
  if (!small(format) && !small(liveFormat)) return false;
  if (small(format)) format = 'h264';
  if (small(liveFormat)) liveFormat = 'h264';
  try { sessionStorage.setItem(KEY, format); sessionStorage.setItem(LIVE_KEY, liveFormat); } catch {}
  return true;
}
