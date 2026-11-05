import {studioVersionCompatibility} from '../../../../lib/dealers/dealer-studio-versions.mjs';

// Miljö (V3) in Admin: each dealer's Dealer Studio versions, read from GET /api/forge/<dealer>/studio.
// The pages list them before the older free-placed environments (project.lanes, V2); the helpers here are
// pure so the pages and their tests read the same rows.

export const V3_PARTS = Object.freeze(['source','background','table','chair']);
export const V3_PART_LABELS = Object.freeze({source:'Dealer',background:'Bakgrund',table:'Bordsgrafik',chair:'Stol'});
export const V3_STATUS = Object.freeze({
  passed:{label:'Uppmätt',tone:'ok'},
  failed:{label:'Avvikelse',tone:'danger'},
  unverified:{label:'Ej verifierad',tone:'warn'},
});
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
    id:version.id, dealerId:state.dealer.id, dealerLabel:state.dealer.label, title:version.title, sequence:version.sequence,
    createdAt:version.createdAt, status:versionChecks(version).status, href:dealerEnvironmentHref(state.dealer.id, version.id),
  })));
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
