import {retainBlackjackTableGeometry} from './composition-settings.mjs';

const experienceIds=value=>value?[value.backgroundId,...(value.media??[]).map(row=>row.assetId)]:[];

// A retired visual does not revoke a game or rewrite its immutable material.
// Only choices already captured in this lane may replace it. A table also
// needs its own saved geometry; deleting decoration never invents calibration.
export function retainAvailableLaneMaterials(lane,assets){
 const available=new Map(assets.map(asset=>[asset.id,asset]));
 for(const role of ['background','table']){
  const layer=lane.layers?.[role];if(!layer)continue;
  layer.allowed=layer.allowed.filter(id=>available.get(id)?.role===role);
  if(layer.default!==null&&!layer.allowed.includes(layer.default)){
   layer.default=layer.allowed.find(id=>!lane[`${role}Playback`]?.rules.some(rule=>rule.assetId===id)
    &&(role!=='table'||!lane.composition?.blackjackTables?.length||lane.composition.blackjackTables.some(row=>row.tableId===id)))??null;
   if(!layer.default)layer.enabled=false;
   else if(role==='background'&&layer.mode!=='baked')layer.mode=available.get(layer.default).contentType.startsWith('video/')?'video':'image';
  }
  const policy=lane[`${role}Playback`];
  if(policy)policy.rules=layer.enabled&&layer.default?policy.rules.filter(rule=>layer.allowed.includes(rule.assetId)):[];
 }
 if(lane.composition)retainBlackjackTableGeometry(lane.composition,lane.layers.table.allowed);
 if(lane.composition?.details){
  lane.composition.details=lane.composition.details.filter(row=>available.get(row.assetId)?.role==='detail');
  if(!lane.composition.details.length)delete lane.composition.details;
 }
 if(lane.illustration&&!available.has(lane.illustration))delete lane.illustration;
 if(experienceIds(lane.backgroundExperience).some(id=>!available.has(id)))delete lane.backgroundExperience;
 return lane;
}

export function availableMaterialSelection(selection,{assets,dealerAvailable=true}){
 const next=structuredClone(selection),composition=next.composition;if(!composition)return next;
 const available=new Set(assets.map(asset=>asset.id));
 const lane={layers:{background:composition.background,table:composition.table},composition:composition.settings,
  backgroundPlayback:composition.backgroundPlayback,tablePlayback:composition.tablePlayback,
  ...(composition.backgroundExperience?{backgroundExperience:composition.backgroundExperience}:{})};
 retainAvailableLaneMaterials(lane,assets);
 if(next.choices?.background)Object.assign(next.choices.background,structuredClone(composition.background));
 composition.assets=composition.assets.filter(asset=>available.has(asset.id));
 if(composition.backgroundExperience&&!lane.backgroundExperience){
  delete composition.backgroundExperience;
  // The ordinary browser composition has only granted visual layers. An
  // incomplete V3 experience cannot leave audio, private motion clips or its
  // measured-only fields in that older projection. Keep the frozen input intact.
  const visible=new Set([...composition.background.allowed,...composition.table.allowed]);
  composition.assets=composition.assets.filter(asset=>visible.has(asset.id)&&['background','table'].includes(asset.role))
   .map(({id,role,label,contentType,src})=>({id,role,label,contentType,src}));
 }
 if(!dealerAvailable&&composition.dealer)composition.dealer.enabled=false;
 // Branding overrides are choices, too. A removed default may not survive
 // there after the composition selected its allowed fallback.
 for(const role of ['background','table'])if(next.branding?.[role]&&!available.has(next.branding[role])){
  if(composition[role].default)next.branding[role]=composition[role].default;else delete next.branding[role];
 }
 return next;
}
