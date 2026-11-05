import {createHash} from 'node:crypto';
import {layerAssetPath} from '../../packages/presentation/contracts/presentation-layers.mjs';
import {normalizeBackgroundAnimationProfile} from '../../packages/presentation/contracts/background-animation-profile.mjs';

// Syntetisk bakgrundsupplevelse i dagens fulla format: 12 zoner, 12 effekter och 4 rörelseklipp.
// Inga verkliga filer, ingen databas och inget godkännande. Talen har den precision Admins
// redigerare och importerade profiler ger i dag: procent/100 med flyttalsrester, mittpunkter
// som summor och frihandsmasker med 16–17 värdesiffror. Samma indata ger samma bytes.
const hash = value => createHash('sha256').update(value).digest('hex');
const uuid = (seed, n) => { const h = hash(`${seed}:${n}`); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
// Deterministiska tal i [0,1) med full dubbelprecision, som en frihandsmask eller ett externt verktyg.
function random(seed) {
  let n = 0;
  return () => { const h = hash(`${seed}:${n++}`); return parseInt(h.slice(0, 13), 16) / 2 ** 52; };
}
const LABELS = ['Taklampa vänster', 'Taklampa höger', 'Fönster mot gatan', 'Bardisk', 'Vägglampa', 'Akvarium', 'Ljuskrona',
  'Spegel', 'Pelare', 'Hylla med flaskor', 'Golvlampa', 'Takfönster'];
const KINDS = ['motion-clip', 'motion-clip', 'motion-clip', 'motion-clip', 'light-glow', 'light-glow', 'light-variation',
  'light-variation', 'dust', 'dust', 'light-glow', 'daylight'];
const DESCRIPTION = 'Ljuset lever lite i takt med rummet och följer kvällen; när någon vinner tänds lampan kort och klingar sedan ut lugnt.';

/** {experience, assets, background}: experience som Admin sparar den, och materialet den binder. */
export function fullBackgroundExperienceFixture({seed = 'full-experience', withMasks = true} = {}) {
  const next = random(seed);
  const background = {schemaVersion:1, id:uuid(seed, 'background'), role:'background', label:'Lounge kväll', sha256:hash(`${seed}:background`),
    size:812345, contentType:'image/webp', width:1920, height:1080};
  background.pathname = layerAssetPath(background);
  const assetVersion = uuid(seed, 'asset-version');
  const zones = [], effects = [], clips = [];
  for (let index = 0; index < 12; index++) {
    const column = index % 4, row = Math.floor(index / 4);
    // Redigeraren: procent med en decimal delat med 100. Import: pixel delat med bildens mått.
    const x = index % 2 ? (column * 24.7 + 1.3) / 100 : (column * 470 + 37) / 1920;
    const y = index % 2 ? (row * 31.9 + 2.1) / 100 : (row * 340 + 23) / 1080;
    const width = index % 2 ? (17.3 + column * .7) / 100 : (397 + column * 13) / 1920;
    const height = index % 2 ? (21.9 + row * 1.1) / 100 : (233 + row * 17) / 1080;
    const id = uuid(seed, `zone-${index}`);
    const mask = withMasks && ['light-variation', 'daylight'].includes(KINDS[index]) ? {polygons:[Array.from({length:10}, (_, point) => {
      const angle = point / 10 * 2 * Math.PI, radius = .38 + next() * .1;
      return [.5 + Math.cos(angle) * radius, .5 + Math.sin(angle) * radius];
    })]} : null;
    zones.push({id, label:LABELS[index], rect:[x, y, width, height], anchor:[x + width / 2, y + height / 2],
      ...(mask ? {mask} : {}), description:index % 3 ? DESCRIPTION.slice(0, 28 + index * 7) : ''});
    const kind = KINDS[index];
    let clip = null;
    if (kind === 'motion-clip') {
      const aspect = width * 1920 / (height * 1080), clipHeight = 720, clipWidth = Math.round(clipHeight * aspect / 2) * 2;
      const sha256 = hash(`${seed}:clip-${index}`), frames = 192 + index * 24;
      clip = {name:`${sha256}.mp4`, sha256, backgroundSha256:background.sha256, width:clipWidth, height:clipHeight, fps:24,
        durationMs:frames / 24 * 1000, zoneRect:[x, y, width, height]};
      const asset = {schemaVersion:1, id:uuid(seed, `clip-asset-${index}`), role:'background', label:`Rörelse ${LABELS[index]}`, sha256, size:2_400_000 + index,
        contentType:'video/mp4', width:clipWidth, height:clipHeight, video:{fps:24, frames, durationMs:clip.durationMs, hasAudio:false}};
      asset.pathname = layerAssetPath(asset);
      clips.push(asset);
    }
    const trigger = kind === 'daylight' ? {mode:'timeline', initialOn:true}
      : index % 3 === 0 ? {mode:'schedule', initialOn:false, schedule:{intervalSeconds:900 + index * 60, jitterPercent:20, chancePercent:80}}
      : {mode:index % 3 === 1 ? 'loop' : 'toggle', initialOn:true};
    effects.push({id, zoneId:id, kind, enabled:true, intensity:kind === 'motion-clip' || kind === 'daylight' ? 1 : .12 + index / 100,
      cycleSeconds:kind === 'motion-clip' ? 20 : kind === 'daylight' ? 600 : 16 + index, color:'#ffd8a1', clip, trigger});
  }
  const profile = normalizeBackgroundAnimationProfile({schemaVersion:3, source:{assetVersion, sha256:background.sha256, width:1920, height:1080},
    quality:{target:'high'}, playback:{enabled:true}, zones, effects, experience:{timeline:{durationSeconds:3600, start:0, autoplay:true, loop:true}, audio:[]}});
  const sourceManifest = {schemaVersion:1, standard:{id:'scoutgaming-media-v3', revision:1}, kind:'background', assetVersion,
    sha256:background.sha256, size:background.size, contentType:background.contentType, width:1920, height:1080, binding:{sceneCanvas:{width:1920, height:1080}}};
  const experience = {schemaVersion:1, versionId:uuid(seed, 'version'), backgroundId:background.id, sourceManifest, profile,
    media:clips.map(asset => ({sha256:asset.sha256, assetId:asset.id}))};
  return {experience, assets:[background, ...clips], background};
}
