// Arkivet i Admin (Scener → Arkiv) är dealernas sparade scener: versionerna i deras profiler (studioVersions). Här finns
// reglerna för när en sparad scen kan tas bort, Töm arkivet och vad som händer med de sparade scenerna när ett material de
// pekar på tas bort (Jakob 7 november 2026: "Arkiverade saker ska kunna slängas lika lätt som annat"). Inga anrop här.
//
// Ett material i biblioteket som en sparad scen pekar på (versionen bär en kopia av materialets id och sökväg) går att ta
// bort: den sparade scenen tas bort med materialet. Kan scenen inte tas bort för att den är ensam om bordets uppmätta
// plats, och materialet inte är bordet, behålls scenen utan materialet. Annars stoppar den (requires).
import {canonicalStudioJson} from '../../../../packages/studio-registry/server/document-contract.mjs';

const ROLES=Object.freeze(['background','table','chair']);
const text=value=>canonicalStudioJson(value??null);
const named=(value,id)=>text(value).includes(JSON.stringify(id));
/** Pekar värdet på materialet: dess exakta id eller sökväg någonstans i värdet. */
export const refersTo=(value,asset)=>{const json=text(value);return json.includes(JSON.stringify(asset.id))||json.includes(asset.pathname);};

/**
 * Det som hindrar att en sparad scen tas bort. `others` är dealerns sparade scener som blir kvar och `materials` dealerns
 * sparade material: standardbordet läser bordets uppmätta plats ur deras manifest, så den sista scenen som bär platsen
 * stannar.
 */
export function versionRemovalRequires({version,others=[],materials=[],project=null,administration=null}){
  const placement=version.manifests?.table?.placements?.length>0;
  const tables=[...others.map(row=>row.manifests?.table),...materials.filter(row=>row.role==='table').map(row=>row.manifest)];
  return [...(named(project,version.id)?[{code:'version_in_project',text:'Projektet pekar på den sparade scenen.'}]:[]),
    ...(named(administration,version.id)?[{code:'version_in_administration',text:'Ett spelbord pekar på den sparade scenen.'}]:[]),
    ...(placement&&!tables.some(row=>row?.sha256===version.manifests.table.sha256&&row.placements?.length)
      ?[{code:'version_holds_placement',text:'Den sparade scenen är ensam om bordets uppmätta plats, som standardbordet behöver.'}]:[])];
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
 * Vad som händer med de sparade scenerna när materialet tas bort. `profiles` är [{dealerId, revision, profile}] för
 * projektets dealers, `dealers` projektets dealers (namnen). En rad per sparad scen som pekar på materialet:
 *   remove  – scenen tas bort med materialet;
 *   strip   – scenen behålls utan materialet (den bär bordets plats och materialet är inte bordet);
 *   blocked – scenen stoppar borttagningen (`text` säger varför).
 * Pekar dealerns profil på materialet utanför de sparade scenerna stoppar det också (versionId null).
 */
export function archiveMaterialUses({profiles=[],dealers=[],asset,project=null,administration=null}){
  const out=[],label=id=>dealers.find(row=>row.id===id)?.label??id;
  for(const {dealerId,revision,profile} of profiles){
    if(!refersTo(profile,asset))continue;
    const versions=profile.studioVersions??[],materials=profile.studioMaterials??[];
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
    if(refersTo({...profile,studioVersions:[]},asset))
      out.push({dealerId,dealerName:label(dealerId),revision,versionId:null,name:'',action:'blocked',text:'Dealerns sparade material pekar på filen.'});
  }
  return out;
}

/** Dealerns profil efter borttagningen: scenerna som tas bort försvinner, de som behålls tappar materialet. */
export function profileWithoutMaterial(profile,uses,asset){
  const remove=new Set(uses.filter(row=>row.action==='remove').map(row=>row.versionId)),strip=new Set(uses.filter(row=>row.action==='strip').map(row=>row.versionId));
  const versions=(profile.studioVersions??[]).filter(row=>!remove.has(row.id)).map(row=>strip.has(row.id)?versionWithout(row,asset).version:row);
  return {...profile,studioVersions:renumbered(versions)};
}
