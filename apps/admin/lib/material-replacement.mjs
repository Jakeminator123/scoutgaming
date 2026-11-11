import {canonicalStudioJson,StudioStorageError} from '../../../packages/studio-registry/server/document-contract.mjs';
import {layerAssetFitsGame} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {validatePresentationPackage,laneMaterialIds} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {detailAssetIds} from '../../../packages/presentation/contracts/scene-details.mjs';
import {backgroundExperienceAssetIds} from '../../../packages/presentation/contracts/background-experience.mjs';
import {createHash} from 'node:crypto';
import {retainBlackjackTableGeometry} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {retainAvailableLaneMaterials} from '../../../packages/presentation/contracts/material-availability.mjs';
import {lobbyMediaAssetIds} from '../../../packages/presentation/contracts/lobby-media.mjs';
import {PARTNER_ASSIGNMENT_KEY} from '../../../packages/presentation/server/presentation-package.mjs';

const fail=()=>{throw new StudioStorageError('studio_material_replacement_incompatible',409);};
// What the package still uses after the change: the scenes' material and each registered dealer's lobbymedia, which
// the package contract requires in `assets` (as retained-presentation.mjs keeps it). Without the lobbymedia every
// company whose dealers have it was refused with 422 studio_invalid_presentation.
const packageAssetIds=presentation=>new Set([...presentation.lanes.flatMap(laneMaterialIds),
 ...(presentation.registeredDealers??[]).flatMap(dealer=>lobbyMediaAssetIds(dealer.lobby))]);
// resource.rename changes only this display field. Bytes, storage identity,
// role, game and rendering dimensions must still match the frozen capture.
const materialIdentity=({label,...identity})=>identity;
const sameMaterial=(left,right)=>canonicalStudioJson(materialIdentity(left))===canonicalStudioJson(materialIdentity(right));
export const usesMaterial=(lane,id)=>['background','table'].some(role=>lane.layers[role].default===id||lane.layers[role].allowed.includes(id)
  ||lane[`${role}Playback`]?.rules.some(rule=>rule.assetId===id))||lane.composition?.blackjackTables?.some(row=>row.tableId===id)||detailAssetIds(lane.composition).includes(id)||backgroundExperienceAssetIds(lane.backgroundExperience).includes(id);

// A detached file cannot leave its old effect bound to a different source.
// The new revision is deterministic so consequence preview and apply agree.
export function detachBackgroundExperience(lane,id){
 const experience=lane.backgroundExperience;if(!experience)return;
 if(experience.backgroundId===id){delete lane.backgroundExperience;return;}
 const removed=new Set(experience.media.filter(row=>row.assetId===id).map(row=>row.sha256));if(!removed.size)return;
 experience.media=experience.media.filter(row=>row.assetId!==id);
 experience.profile.effects=experience.profile.effects.filter(row=>!removed.has(row.clip?.sha256));
 if(experience.profile.experience)experience.profile.experience.audio=experience.profile.experience.audio.filter(row=>!removed.has(row.sha256));
 const hash=createHash('sha256').update(canonicalStudioJson(experience)).digest('hex');
 experience.versionId=[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].join('-');
}

// A replacement never invents table calibration. Each affected table must
// already permit the substitute, with saved geometry wherever it had geometry.
export function replaceLaneMaterial(lane,source,replacement){
 if(source.id===replacement.id||source.role!==replacement.role||!['background','table'].includes(source.role))fail();
 if(source.role==='table'&&['blackjack','roulette'].some(game=>layerAssetFitsGame(source,game)!==layerAssetFitsGame(replacement,game)))fail();
 if(!usesMaterial(lane,source.id))return;
 detachBackgroundExperience(lane,source.id);
 const role=source.role,layer=lane.layers[role];
 if(role==='table'&&(!layer.allowed.includes(replacement.id)
   ||lane.composition?.blackjackTables?.some(row=>row.tableId===source.id)&&!lane.composition.blackjackTables.some(row=>row.tableId===replacement.id)))fail();
 layer.allowed=[...new Set(layer.allowed.map(id=>id===source.id?replacement.id:id))];
 if(layer.default===source.id){
  layer.default=replacement.id;
  if(role==='background'&&layer.mode!=='baked')layer.mode=replacement.contentType.startsWith('video/')?'video':'image';
 }
 // Event clips are removed, not relabelled as unrelated replacement footage.
 if(lane[`${role}Playback`])lane[`${role}Playback`].rules=lane[`${role}Playback`].rules.filter(rule=>rule.assetId!==source.id);
 retainBlackjackTableGeometry(lane.composition,lane.layers.table.allowed);
}

export function replacePresentationMaterial(presentation,source,replacement){
 const next=structuredClone(presentation),existing=next.assets.find(asset=>asset.id===replacement.id);
 const original=next.assets.find(asset=>asset.id===source.id);
 if(!original||!sameMaterial(original,source))fail();
 if(existing&&!sameMaterial(existing,replacement))fail();
 for(const lane of next.lanes)replaceLaneMaterial(lane,source,replacement);
 next.assets=next.assets.filter(asset=>asset.id!==source.id);
 if(!existing)next.assets.push(structuredClone(replacement));
 const used=packageAssetIds(next);next.assets=next.assets.filter(asset=>used.has(asset.id));
 return validatePresentationPackage(next);
}

// Ta bort ett material som bara är ett tillåtet val (layer-asset-deletion.mjs): bolagets publicerade presentation
// släpper det ur varje scens tillåtna val, som projektet gör (retainAvailableLaneMaterials), och bolagets egna val
// av det försvinner. Inget spelbord visar det, så ingen ersättare behövs.
export function removePresentationMaterial(presentation,source){
 const next=structuredClone(presentation),assets=next.assets.filter(asset=>asset.id!==source.id);
 for(const lane of next.lanes)retainAvailableLaneMaterials(lane,assets);
 const used=packageAssetIds(next);next.assets=assets.filter(asset=>used.has(asset.id));
 return validatePresentationPackage(next);
}
// Admins listor i tilldelningen (partner-assignment.mjs, assignment.backgrounds och .tables) följer materialet: Ta bort
// tar bort id:t ur listan och Ersätt byter det mot ersättaren på samma plats. Annars pekar listan på material som inte
// finns, och nästa publicering (appearance-options.mjs companyAppearance) släpper ersättaren ur varje scen där den inte
// är förvalet, eftersom en lista är sanningen för sitt lager. Utan lista ändras inget.
const ASSIGNED_LISTS=Object.freeze({background:'backgrounds',table:'tables'});
function followAssignedList(branding,source,replacementId=null){
 const assignment=branding[PARTNER_ASSIGNMENT_KEY],list=ASSIGNED_LISTS[source.role];
 if(!list||!assignment||typeof assignment!=='object'||Array.isArray(assignment)||!Array.isArray(assignment[list])||!assignment[list].includes(source.id))return;
 assignment[list]=[...new Set(assignment[list].flatMap(id=>id!==source.id?[id]:replacementId?[replacementId]:[]))];
}
export function removeMaterialBranding(branding,source){
 const next=structuredClone(branding);
 if(next[source.role]===source.id)delete next[source.role];
 for(const override of Object.values(next.roomOverrides??{}))if(override?.[source.role]===source.id)delete override[source.role];
 followAssignedList(next,source);
 return next;
}

export function replaceMaterialBranding(branding,source,replacement){
 const next=structuredClone(branding);
 if(next[source.role]===source.id)next[source.role]=replacement.id;
 for(const override of Object.values(next.roomOverrides??{}))if(override[source.role]===source.id)override[source.role]=replacement.id;
 followAssignedList(next,source,replacement.id);
 return next;
}
