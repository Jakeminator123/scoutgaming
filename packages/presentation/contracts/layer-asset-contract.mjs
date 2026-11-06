// Browser-safe immutable layer assets, shared by project and package validation.
import {MATERIALS} from './material-catalog.mjs';
import {BACKGROUND_AUDIO_MAX_BYTES} from './background-audio.mjs';
const knownSources = new Map(MATERIALS.flatMap(material=>material.sources.map(source=>[source.sha256,{material,source}])));
export const LAYER_ASSET_ROLES = Object.freeze(['background', 'table']);
// Material roles: the two scene layers plus the environment picture (miljöbild), an image shown in the
// lobby and Admin only. An illustration is never a layer: a lane cannot allow or select it, and the game never draws it.
// `portrait` (lobbymedia, capability v47): a dealer's lobby still (image) or silent lobby loop (video), derived by the
// engine from the dealer's base loop and bound on the registered dealer (dealers[].lobby). Never a layer either.
// `detail` (Detaljer, capability v52): an image a composition places on the dealer plane (scene-details.mjs). Not a lane layer.
export const MATERIAL_ROLES = Object.freeze([...LAYER_ASSET_ROLES, 'illustration', 'background-audio', 'portrait', 'detail']);
export const UPLOAD_MATERIAL_ROLES = Object.freeze([...LAYER_ASSET_ROLES, 'background-audio', 'detail']);
const ROLE_FOLDERS = Object.freeze({ background: 'backgrounds', table: 'tables', illustration: 'illustrations', 'background-audio':'background-audio', portrait: 'portraits', detail: 'details' });
export const LAYER_ASSET_TYPES = Object.freeze({
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/wav':'wav',
});
export const MAX_LAYER_ASSET_BYTES = 128 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const reject = () => { throw Object.assign(new Error('studio_invalid_presentation'), { statusCode: 422 }); };
const plain = value => value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function exact(value, required, optional = []) {
  if (!plain(value) || Object.getOwnPropertySymbols(value).length
    || Object.getOwnPropertyNames(value).length !== Object.keys(value).length
    || required.some(key => !Object.hasOwn(value, key))
    || Object.keys(value).some(key => ![...required, ...optional].includes(key))) reject();
  for (const key of Object.keys(value)) if (!Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')) reject();
}
function text(value, max = 80) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim()
    || value.length > max || /[\u0000-\u001f\u007f-\u009f<>]/u.test(value)) reject();
  return value;
}
const assetId = value => typeof value === 'string' && uuid.test(value);
export function layerAssetPath(asset) {
  const extension = Object.hasOwn(LAYER_ASSET_TYPES,asset.contentType)?LAYER_ASSET_TYPES[asset.contentType]:null;
  if (!MATERIAL_ROLES.includes(asset.role) || !assetId(asset.id) || !hash.test(asset.sha256) || !extension
    || ['illustration', 'detail'].includes(asset.role) && !asset.contentType.startsWith('image/')
    || asset.role === 'portrait' && !/^(?:image|video)\//.test(asset.contentType)
    || (asset.role === 'background-audio') !== (asset.contentType === 'audio/wav')) reject();
  return `croupier/media/${ROLE_FOLDERS[asset.role]}/${asset.id}/${asset.sha256}.${extension}`;
}
export function validateLayerAsset(value) {
  exact(value, ['schemaVersion', 'id', 'role', 'label', 'sha256', 'size', 'contentType', 'pathname', 'width', 'height'], ['game','video','audio']);
  if (value.schemaVersion !== 1 || !Number.isSafeInteger(value.size) || value.size < 16 || value.size > MAX_LAYER_ASSET_BYTES
    || ![value.width, value.height].every(n => Number.isSafeInteger(n) && (value.role==='background-audio' ? n===0 : n>=1&&n<=16384))
    || value.pathname !== layerAssetPath(value)) reject();
  if (value.role==='background-audio') {
    exact(value.audio,['durationMs','sampleRate','channels']);
    if (value.size>BACKGROUND_AUDIO_MAX_BYTES || !Number.isFinite(value.audio.durationMs) || value.audio.durationMs<100 || value.audio.durationMs>600000
      || !Number.isInteger(value.audio.sampleRate) || value.audio.sampleRate<8000 || value.audio.sampleRate>96000 || ![1,2].includes(value.audio.channels)) reject();
  } else if (Object.hasOwn(value,'audio')) reject();
  if (Object.hasOwn(value,'video')) {
    exact(value.video,['fps','frames','durationMs','hasAudio']);
    const v=value.video;
    if (!value.contentType.startsWith('video/') || !Number.isFinite(v.fps) || v.fps<=0 || v.fps>240 || !Number.isSafeInteger(v.frames) || v.frames<1
      || !Number.isFinite(v.durationMs) || v.durationMs<=0 || Math.abs(v.frames/v.fps*1000-v.durationMs)>0.001 || typeof v.hasAudio!=='boolean') reject();
  }
  text(value.label);
  if (Object.hasOwn(value,'game') && (value.role !== 'table' || !['blackjack','roulette'].includes(value.game))) reject();
  const known=knownSources.get(value.sha256);
  if (known && (known.material.role!==value.role
    || ['size','contentType','width','height'].some(key=>value[key]!==known.source[key])
    || value.game!==undefined && value.game!==known.material.game)) reject();
  return structuredClone(value);
}

// Durable server lifecycle metadata, separate from the playable/restorable library.
export function validateLayerAssetDeletion(value){
 exact(value,['asset','state','requestedAt'],value?.state==='deleted'?['completedAt']:[]);
 validateLayerAsset(value.asset);
 if(!['pending','deleted'].includes(value.state))reject();
 for(const key of value.state==='deleted'?['requestedAt','completedAt']:['requestedAt']){
  if(typeof value[key]!=='string'||!Number.isFinite(Date.parse(value[key]))||new Date(value[key]).toISOString()!==value[key])reject();
 }
 if(value.state==='deleted'&&Date.parse(value.completedAt)<Date.parse(value.requestedAt))reject();
 return value;
}

// Legacy tables remain blackjack-only. Labels never establish game identity.
export function layerAssetFitsGame(asset, game='blackjack') {
  if (!asset || !['blackjack','roulette'].includes(game) || !LAYER_ASSET_ROLES.includes(asset.role)) return false;
  const known=knownSources.get(asset.sha256);
  if (known && (known.material.role!==asset.role
    || ['size','contentType','width','height'].some(key=>asset[key]!==known.source[key])
    || asset.game!==undefined && asset.game!==known.material.game)) return false;
  if (asset.role==='background') return asset.game===undefined;
  return asset.role==='table' && (asset.game ?? known?.material.game ?? 'blackjack')===game;
}
