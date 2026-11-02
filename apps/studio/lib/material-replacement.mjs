import {canonicalStudioJson,StudioStorageError} from '../../../packages/studio-registry/server/document-contract.mjs';
import {layerAssetFitsGame} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {validatePresentationPackage} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {retainBlackjackTableGeometry} from '../../../packages/presentation/contracts/composition-settings.mjs';

const fail=()=>{throw new StudioStorageError('studio_material_replacement_incompatible',409);};
// resource.rename changes only this display field. Bytes, storage identity,
// role, game and rendering dimensions must still match the frozen capture.
const materialIdentity=({label,...identity})=>identity;
const sameMaterial=(left,right)=>canonicalStudioJson(materialIdentity(left))===canonicalStudioJson(materialIdentity(right));
export const usesMaterial=(lane,id)=>['background','table'].some(role=>lane.layers[role].default===id||lane.layers[role].allowed.includes(id)
  ||lane[`${role}Playback`]?.rules.some(rule=>rule.assetId===id))||lane.composition?.blackjackTables?.some(row=>row.tableId===id);

// A replacement never invents table calibration. Each affected table must
// already permit the substitute, with saved geometry wherever it had geometry.
export function replaceLaneMaterial(lane,source,replacement){
 if(source.id===replacement.id||source.role!==replacement.role||!['background','table'].includes(source.role))fail();
 if(source.role==='table'&&['blackjack','roulette'].some(game=>layerAssetFitsGame(source,game)!==layerAssetFitsGame(replacement,game)))fail();
 if(!usesMaterial(lane,source.id))return;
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
 return validatePresentationPackage(next);
}

export function replaceMaterialBranding(branding,source,replacement){
 const next=structuredClone(branding);
 if(next[source.role]===source.id)next[source.role]=replacement.id;
 for(const override of Object.values(next.roomOverrides??{}))if(override[source.role]===source.id)override[source.role]=replacement.id;
 return next;
}
