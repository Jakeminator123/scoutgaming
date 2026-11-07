import {studioVersionCompatibility} from '../../../../lib/dealers/dealer-studio-versions.mjs';
import {desktopSceneStill,stillRectPercent} from '../../../../../../packages/presentation/runtime/scene-still.mjs';
import {studioCheckLabels,studioVersionStatus} from '../dealers/dealer-studio-status.mjs';

// Miljö (V3) in Admin: each dealer's Dealer Studio versions, read from GET /api/forge/<dealer>/studio.
// The pages list them before the older free-placed environments (project.lanes, V2); the helpers here are
// pure so the pages and their tests read the same rows.

export const V3_PARTS = Object.freeze(['source','background','table','chair']);
export const V3_PART_LABELS = Object.freeze({source:'Dealer',background:'Bakgrund',table:'Bordsgrafik',chair:'Stol'});
// The words of the V3 check and of a version's status live in one place (dealers/dealer-studio-status.mjs), shared
// with the dealer's Miljö tab.
export const V3_STATUS = studioCheckLabels;
const rank = {failed:2,unverified:1,passed:0};

/** The dealer's Miljö tab, optionally with one version selected. */
export function dealerEnvironmentHref(dealerId, versionId) {
  const params = new URLSearchParams({flik:'miljo'});
  if (versionId) params.set('version', versionId);
  return '/admin/dealers/' + encodeURIComponent(dealerId) + '?' + params;
}

/** The V3 check per part, and the worst of them for the whole version: one deviation is a deviation. */
export function versionChecks(version) {
  const report = studioVersionCompatibility(version);
  const parts = V3_PARTS.map(part => ({part, label:V3_PART_LABELS[part], status:report[part].status,
    details:report[part].checks.filter(check => check.status !== 'passed').map(check => check.detail)}));
  const status = parts.reduce((worst, part) => rank[part.status] > rank[worst] ? part.status : worst, 'passed');
  return {status, parts};
}

/** One row per saved version, the newest first within each dealer; dealers keep the order they were read in. */
export function v3Environments(states) {
  return states.flatMap(state => [...(state.versions ?? [])].sort((a, b) => b.sequence - a.sequence).map(version => ({
    id:version.id, dealerId:state.dealer.id, dealerLabel:state.dealer.label, title:version.title, ...versionName(version.title), sequence:version.sequence,
    createdAt:version.createdAt, status:versionChecks(version).status, href:dealerEnvironmentHref(state.dealer.id, version.id),
    cover:versionCover(state.dealer.id, version),
  })));
}

// The same words as the dealer's Miljö tab: a saved version is a candidate. Neither the version nor its check report carries
// an approval or a spelbord that uses it (docs/TERMINOLOGI.md, Miljö), so no version card says "Används av".
export const V3_CANDIDATE = studioVersionStatus;

/**
 * A version title without the content hash a saved title can end with ("Kevin V3 · stabil vila · b511e4f6"): the card
 * names the version and keeps the hash for a quiet line. A hash is 7–64 hex characters with both a digit and a letter,
 * after a space or a separator, so a word or a year at the end stays in the name.
 */
export function versionName(title) {
  const text = String(title ?? '').trim(), match = /^(.*?\S)\s*(?:[·|–—-]\s*)?\b([0-9a-f]{7,64})$/i.exec(text);
  return match && /\d/.test(match[2]) && /[a-f]/i.test(match[2]) ? {name:match[1].replace(/\s*[·|–—-]$/, ''), hash:match[2]} : {name:text, hash:''};
}

const percent = rect => { const box = stillRectPercent(rect); return {left:box.left + '%', top:box.top + '%', width:box.width + '%', height:box.height + '%'}; };
/**
 * A version's card picture, drawn as the older environments' cards (scene-cover.tsx) with the compositor's still geometry:
 * its background cover-fitted on a computer screen and its table graphics at the measured binding (the table manifest's
 * transform on its scene canvas, as Dealer Studio's preview draws it), else at the default placement. Images only, read
 * through the version at card size (GET /api/forge/<dealer>/studio/<version>/<role>/preview); Dealer Studio keeps no picture of its preview.
 */
export function versionCover(dealerId, version) {
  const image = role => { const material = version?.[role]; return material && String(material.contentType ?? '').startsWith('image/') ? material : null; };
  const background = image('background'), table = image('table');
  const url = role => '/api/forge/' + encodeURIComponent(dealerId) + '/studio/' + encodeURIComponent(version.id) + '/' + role + '/preview';
  const still = desktopSceneStill({background, table}), rect = role => still.layers.find(layer => layer.role === role)?.rect;
  const binding = version?.manifests?.table?.binding, transform = Array.isArray(binding?.transform) && binding.transform.length === 6 ? [...binding.transform] : null;
  const canvas = [binding?.sceneCanvas?.width, binding?.sceneCanvas?.height].every(n => Number.isFinite(n) && n > 0) ? [binding.sceneCanvas.width, binding.sceneCanvas.height] : [1920, 1080];
  return {
    background:background ? {url:url('background'), style:rect('background') ? percent(rect('background')) : null} : null,
    table:table ? {url:url('table'), width:table.width, height:table.height, measured:transform ? {canvas, transform} : null,
      style:!transform && rect('table') ? percent(rect('table')) : null} : null,
    caption:background ? null : version?.background ? 'Bakgrunden är en video' : 'Ingen bakgrund vald',
  };
}

/** The measured material (V3 intake) of one role across the dealers, with the versions that use each file. */
export function v3Materials(states, role) {
  return states.flatMap(state => (state.materials ?? []).filter(material => material.kind === 'studio-material' && material.role === role).map(material => ({
    id:material.id, role:material.role, label:material.label, contentType:material.contentType, width:material.width, height:material.height,
    sha256:material.sha256, manifest:Boolean(material.manifest), dealerId:state.dealer.id, dealerLabel:state.dealer.label,
    url:'/api/forge/' + encodeURIComponent(state.dealer.id) + '/studio/materials/' + encodeURIComponent(material.id),
    uses:(state.versions ?? []).filter(version => version[role]?.id === material.id).map(version => ({id:version.id, title:version.title, sequence:version.sequence})),
  })));
}

/**
 * How an older environment (V2 lane) relates to one measured version: background and table graphics are the same
 * file when the bytes match (sha256), a chair has no place in a V2 environment, and placement in a V2 environment
 * is always set by hand, so it is a deviation from the version's measured binding.
 */
export function laneVersionMatch(lane, assets, version) {
  const file = id => assets.find(asset => asset.id === id);
  const part = role => {
    const measured = version[role], chosen = file(lane?.layers?.[role]?.default);
    if (!measured) return {part:role, label:V3_PART_LABELS[role], state:'missing'};
    if (!chosen) return {part:role, label:V3_PART_LABELS[role], state:'unset', measured:measured.label};
    return {part:role, label:V3_PART_LABELS[role], state:chosen.sha256 === measured.sha256 ? 'same' : 'different', measured:measured.label, chosen:chosen.label};
  };
  return [part('background'), part('table'), {part:'chair', label:V3_PART_LABELS.chair, state:version.chair ? 'not-in-v2' : 'missing', measured:version.chair?.label}];
}
