// Arkivet i Admin (Scener → Arkiv) är dealernas sparade scener: versionerna i deras profiler (studioVersions). Här finns
// reglerna för när en sparad scen kan tas bort, Töm arkivet och vad som händer med de sparade scenerna när ett material de
// pekar på tas bort (Jakob 7 november 2026: "Arkiverade saker ska kunna slängas lika lätt som annat"). Inga anrop här, bara
// filmbankernas register: galleriet i Admin (material-gallery.mjs) läser samma regler som servern.
//
// Ett material i biblioteket som en sparad scen pekar på (versionen bär en kopia av materialets id och sökväg) går att ta
// bort: den sparade scenen tas bort med materialet. Bara filmbankens Standardbord (bord A, utpekat med sha256 i
// filmbankernas register) skyddas av sin uppmätta plats, eftersom nya scener och /snabb läser den (Jakob 11 november 2026).
// Varje annat bord tas bort tillsammans med de sparade scener och dealermaterial som bara bär dess plats. Kan en scen inte
// tas bort för att den är ensam om Standardbordets plats, och materialet inte är bordet, behålls scenen utan materialet.
// Annars stoppar den (requires).
import {INHERITED_FILM_BANK_ID,STANDARD_FILM_BANK_ID,registeredTableStandard} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';

const ROLES=Object.freeze(['background','table','chair']);
const STANDARD_TABLES=new Set([STANDARD_FILM_BANK_ID,INHERITED_FILM_BANK_ID].map(id=>registeredTableStandard(id)?.tableSha256).filter(Boolean));
/** Är filen filmbankens Standardbord: samma sha256 som en filmbanks bordsstandard. */
export const isStandardTable=sha256=>typeof sha256==='string'&&STANDARD_TABLES.has(sha256);
/**
 * Pekar värdet på materialet: ett strängvärde (eller en nyckel) någonstans i värdet som är exakt materialets id eller
 * sökväg. En längre sökväg som börjar med materialets (`<sökväg>.v3.json`, `<sökväg>-preview`) är en annan fil.
 * Samma regel används av servern och av galleriet i Admin (material-gallery.mjs).
 */
export function refersTo(value,asset){
  const targets=new Set([asset?.id,asset?.pathname].filter(item=>typeof item==='string'&&item));
  const walk=item=>typeof item==='string'?targets.has(item):Array.isArray(item)?item.some(walk)
    :item!==null&&typeof item==='object'?Object.entries(item).some(([key,child])=>targets.has(key)||walk(child)):false;
  return targets.size>0&&walk(value);
}
/** Pekar värdet på id:t (en sparad scen eller ett material), som ett exakt strängvärde någonstans i värdet. */
export const named=(value,id)=>refersTo(value,{id});

/** Bordets manifest i de sparade scenerna och de sparade materialen: standardbordet läser bordets uppmätta plats ur dem. */
export const placementTables=({versions=[],materials=[]})=>[...versions.map(row=>row.manifests?.table),...materials.filter(row=>row.role==='table').map(row=>row.manifest)];
/**
 * Är manifestet ensamt om Standardbordets uppmätta plats: det är Standardbordets bytes, det har en plats och inget av
 * `tables` bär samma bytes med plats. Ett annat bords plats skyddar ingenting: den går med sitt bord.
 */
export const holdsPlacementAlone=(manifest,tables)=>isStandardTable(manifest?.sha256)&&manifest.placements?.length>0
  &&!tables.some(row=>row?.sha256===manifest.sha256&&row.placements?.length);

/**
 * Det som hindrar att en sparad scen tas bort. `others` är dealerns sparade scener som blir kvar och `materials` dealerns
 * sparade material: standardbordet läser bordets uppmätta plats ur deras manifest, så den sista scenen som bär platsen
 * stannar.
 */
export function versionRemovalRequires({version,others=[],materials=[],project=null,administration=null}){
  return [...(named(project,version.id)?[{code:'version_in_project',text:'Projektet pekar på den sparade scenen.'}]:[]),
    ...(named(administration,version.id)?[{code:'version_in_administration',text:'Ett spelbord pekar på den sparade scenen.'}]:[]),
    ...(holdsPlacementAlone(version.manifests?.table,placementTables({versions:others,materials}))
      ?[{code:'version_holds_placement',text:'Den sparade scenen är ensam om Standardbordets uppmätta plats, som nya scener behöver.'}]:[])];
}

/** Löpnumret är platsen i listan (validateStudioVersions): de som blir kvar numreras om. */
export const renumbered=versions=>versions.map((row,index)=>({...row,sequence:index+1}));

/**
 * Töm arkivet för en dealer: de äldsta först, så att den senaste scen som bär bordets plats blir kvar när flera gör det.
 * `removed` tas bort, `kept` står kvar med det som stoppar.
 */
export function archiveClearPlan({versions=[],materials=[],project=null,administration=null}){
  let remaining=[...versions];const removed=[],kept=[];
  for(const version of versions){
    const others=remaining.filter(row=>row!==version),requires=versionRemovalRequires({version,others,materials,project,administration});
    if(requires.length)kept.push({version,requires});else{removed.push(version);remaining=others;}
  }
  return {removed,kept};
}

/** Scenen utan materialet: rollerna som pekar på det töms tillsammans med sina manifest. Null när inget pekade dit. */
export function versionWithout(version,asset){
  const roles=ROLES.filter(role=>version[role]&&refersTo(version[role],asset));
  if(!roles.length)return null;
  const manifests=Object.fromEntries(Object.entries(version.manifests??{}).filter(([role])=>!roles.includes(role)));
  return {version:{...version,...Object.fromEntries(roles.map(role=>[role,null])),manifests},roles};
}

/**
 * Dealermaterial (V3, studioMaterials) som bara bär platsen för ett bord som tas bort: samma bytes som bordet eller ett
 * manifest som pekar på det, när bordet inte är Standardbordet och ingen annan bordsfil i biblioteket har samma bytes
 * (då läses platsen fortfarande för den filen).
 */
export function placementCarriers(materials,asset,project){
  if(asset?.role!=='table'||isStandardTable(asset.sha256))return [];
  const sameBytesRemain=(project?.layerAssets??[]).some(row=>row?.role==='table'&&row.id!==asset.id&&row.sha256===asset.sha256);
  return materials.filter(row=>row?.role==='table'&&(refersTo(row,asset)||!sameBytesRemain&&row.sha256===asset.sha256));
}

/**
 * Vad som händer med de sparade scenerna när materialet tas bort. `profiles` är [{dealerId, revision, profile}] för
 * projektets dealers, `dealers` projektets dealers (namnen). En rad per sparad scen som pekar på materialet:
 *   remove  – scenen tas bort med materialet;
 *   strip   – scenen behålls utan materialet (den bär Standardbordets plats och materialet är inte bordet);
 *   blocked – scenen stoppar borttagningen (`text` säger varför).
 * Ett bord som inte är Standardbordet tar också med sig dealermaterialen som bara bär dess plats (materialId, remove).
 * Pekar dealerns profil på materialet utanför de sparade scenerna annars stoppar det (versionId null). En profil som
 * pekar på materialet men inte kunde läsas (`invalid`) stoppar för just den dealern (versionId null).
 */
export function archiveMaterialUses({profiles=[],dealers=[],asset,project=null,administration=null}){
  const out=[],label=id=>dealers.find(row=>row.id===id)?.label??id;
  for(const {dealerId,revision,profile,invalid} of profiles){
    if(invalid){out.push({dealerId,dealerName:label(dealerId),revision,versionId:null,name:'',action:'blocked',text:'Dealerns sparade scener kunde inte läsas, så filen kan inte släppas.'});continue;}
    const carriers=placementCarriers(profile.studioMaterials??[],asset,project);
    if(!refersTo(profile,asset)&&!carriers.length)continue;
    const versions=profile.studioVersions??[],materials=(profile.studioMaterials??[]).filter(row=>!carriers.includes(row));
    let remaining=[...versions];
    for(const version of versions){
      if(!refersTo(version,asset))continue;
      const row={dealerId,dealerName:label(dealerId),revision,versionId:version.id,name:version.title};
      const others=remaining.filter(item=>item!==version),requires=versionRemovalRequires({version,others,materials,project,administration});
      if(!requires.length){out.push({...row,action:'remove'});remaining=others;continue;}
      const stripped=versionWithout(version,asset);
      if(requires.every(item=>item.code==='version_holds_placement')&&stripped&&!stripped.roles.includes('table')&&!refersTo(stripped.version,asset))
        out.push({...row,action:'strip'});
      else out.push({...row,action:'blocked',text:requires[0].text});
    }
    for(const row of carriers)out.push({dealerId,dealerName:label(dealerId),revision,versionId:null,materialId:row.id,name:row.label,action:'remove'});
    if(refersTo({...profile,studioVersions:[],studioMaterials:materials},asset))
      out.push({dealerId,dealerName:label(dealerId),revision,versionId:null,name:'',action:'blocked',text:'Dealerns sparade material pekar på filen.'});
  }
  return out;
}

/** Dealerns profil efter borttagningen: scenerna och dealermaterialen som tas bort försvinner, scenerna som behålls tappar materialet. */
export function profileWithoutMaterial(profile,uses,asset){
  const remove=new Set(uses.filter(row=>row.action==='remove').map(row=>row.versionId).filter(Boolean)),strip=new Set(uses.filter(row=>row.action==='strip').map(row=>row.versionId));
  const materials=new Set(uses.filter(row=>row.action==='remove'&&row.materialId).map(row=>row.materialId));
  const versions=(profile.studioVersions??[]).filter(row=>!remove.has(row.id)).map(row=>strip.has(row.id)?versionWithout(row,asset).version:row);
  return {...profile,studioVersions:renumbered(versions),...(materials.size?{studioMaterials:(profile.studioMaterials??[]).filter(row=>!materials.has(row.id))}:{})};
}
