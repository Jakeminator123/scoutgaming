import {validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {compositionLabel} from '../../../packages/navigation/control-flow.mjs';
import {backgroundExperienceAssetIds} from '../../../packages/presentation/contracts/background-experience.mjs';
import {retainAvailableLaneMaterials} from '../../../packages/presentation/contracts/material-availability.mjs';
import {detailAssetIds} from '../../../packages/presentation/contracts/scene-details.mjs';
import {lobbyMediaAssetIds} from '../../../packages/presentation/contracts/lobby-media.mjs';
export function layerAssetReferences(project,id){
  const lanes=[...(project.lanes??[]),...(project.dealerTrash??[]).flatMap(entry=>entry.compositions??[])];
  return lanes.filter(lane=>['background','table'].some(role=>lane.layers[role].default===id||lane.layers[role].allowed.includes(id))
    ||lane.composition?.blackjackTables?.some(row=>row.tableId===id)||detailAssetIds(lane.composition).includes(id)||lane.illustration===id
    ||backgroundExperienceAssetIds(lane.backgroundExperience).includes(id)).map(lane=>({id:lane.id,label:compositionLabel(lane.label)}));
}
export function removeLayerAsset(project,id){
  if(!project.layerAssets?.some(asset=>asset.id===id))throw Error('Filen finns inte längre i biblioteket.');
  const next=structuredClone(project);next.layerAssets=next.layerAssets.filter(asset=>asset.id!==id);
  for(const lane of [...(next.lanes??[]),...(next.dealerTrash??[]).flatMap(entry=>entry.compositions??[])])retainAvailableLaneMaterials(lane,next.layerAssets);
  validateProject(next);return next;
}
/**
 * En dealers lobbymedia som tas bort med dealern (Ta bort en dealer, studio-media-deletion.mjs removeDealer): lobbybilden
 * och lobbyloopen i biblioteket, utom det som en annan dealer (också en arkiverad) eller en scen fortfarande pekar på.
 */
export function dealerLobbyRemoval(project,dealerId){
  const dealer=project.dealers?.find(row=>row.id===dealerId)??project.dealerTrash?.find(row=>row.dealer?.id===dealerId)?.dealer;
  const others=[...(project.dealers??[]),...(project.dealerTrash??[]).map(row=>row.dealer)].filter(row=>row&&row.id!==dealerId);
  const kept=new Set(others.flatMap(row=>lobbyMediaAssetIds(row.lobby)));
  return lobbyMediaAssetIds(dealer?.lobby).filter(id=>!kept.has(id)).map(id=>project.layerAssets?.find(row=>row.id===id))
    .filter(row=>row&&layerAssetReferences(project,row.id).length===0);
}
/**
 * Biblioteksfiler som tas bort i samma steg som något annat: ur biblioteket och in i `layerAssetDeletions` som pending,
 * precis som Ta bort på materialet (layer-asset-deletion.mjs). Filernas bytes raderas sedan av referensgrinden (drain).
 */
export function withPendingLayerAssets(project,assets,requestedAt){
  let next=project;for(const asset of assets)next=removeLayerAsset(next,asset.id);
  return {...next,layerAssetDeletions:[...(next.layerAssetDeletions??[]),...assets.map(asset=>({asset:structuredClone(asset),state:'pending',requestedAt}))]};
}
export function restoreLayerAsset(project,asset){
  const existing=project.layerAssets?.find(row=>row.id===asset.id);
  if(existing){if(JSON.stringify(existing)!==JSON.stringify(asset))throw Error('En annan fil har samma id. Ladda om biblioteket.');return project;}
  const next={...project,layerAssets:[...(project.layerAssets??[]),structuredClone(asset)]};validateProject(next);return next;
}
