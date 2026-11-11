import {createHash} from 'node:crypto';
import {canonicalStudioJson,StudioStorageError,validateActor} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {validatePrivateMedia} from '../cloud-media-store.mjs';
import {studioText,validateStudioFraming,validateStudioVersions} from './dealer-studio-versions.mjs';
import {STUDIO_MATERIAL_ROLES,validateStudioMaterial} from './studio-material-versions.mjs';
import {adminMediaPreview,adminMediaResponse} from '../admin-media-response.mjs';
import {filmBankFor} from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {archiveClearPlan,archiveMaterialUses,holdsPlacementAlone,named,placementTables,profileWithoutMaterial,renumbered,versionRemovalRequires} from './dealer-archive.mjs';
import {laneWithTableStandard,tablePlacementForTable,tableStandardFor,tableStandardForBank,usesTableStandard} from '../../../../packages/presentation/contracts/table-standard.mjs';

const fail=(message,code='forge_invalid_version',statusCode=422)=>{throw Object.assign(Error(message),{code,statusCode});};
// Inne i repositoryts transaktion överlever bara StudioStorageError (studioStorageFailure); texten följer med i detail.
const refuse=(message,code,statusCode)=>{const error=new StudioStorageError(code,statusCode);error.detail=message;throw error;};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digest=value=>createHash('sha256').update(value).digest('hex');
const LANE_ID=/^[a-z][a-z0-9-]{0,63}$/;
// The dealers whose Forge materials are read for the standard table's manifests: every dealer of the project, whatever its
// bank (2026-11-07). A manifest's placements are per bank (placements[].filmBank; tablePlacementFor), so a placement for
// Standard 2 uploaded under a PAOW dealer (Vera) is found for Standard 2 and never for PAOW. Before, only the bank's own
// dealers were read, and a bank without a dealer yet (Standard 2) could never get a placement.
const MAX_MANIFEST_DEALERS=64;

/** The Forge profile owns candidates. Existing project/media registries own all playable material. */
export function createDealerStudioService({repository,profileOf,saveProfile,project,dealerOf,ensureReady,putImmutable,privateMedia,mediaOptions,inspectImage,inspectVideo,now=Date.now}) {
  async function context(dealerId) {
    await ensureReady();
    const saved=await project(),dealer=dealerOf(saved.value,dealerId),current=await profileOf(dealerId);
    return {saved,dealer,current};
  }
  const checkRevision=(current,expected)=>{if(expected!==current.revision)fail('Studion har ändrats. Läs in senaste versionen; ditt utkast finns kvar.','studio_forge_conflict',409);};
  async function authorized(stillAuthorized) {if(typeof stillAuthorized!=='function'||await stillAuthorized()!==true)fail('Behörigheten har ändrats.','studio_request_rejected',403);}
  function sameManifestIdentity(profile,manifest){
    if(!manifest)return;
    const existing=[...(profile.studioMaterials??[]).map(row=>row.manifest),...(profile.studioVersions??[]).flatMap(row=>Object.values(row.manifests??{}))];
    if(existing.some(old=>old?.assetVersion===manifest.assetVersion&&canonicalStudioJson(old)!==canonicalStudioJson(manifest)))
      fail('Materialversionen finns redan med ett annat manifest. Skapa en ny materialversion för ändrade bytes eller bindningar.');
  }
  const mediaResponse=(row,request,{preview=false}={})=>{
    const record=validatePrivateMedia({provider:'vercel-blob',...Object.fromEntries(['pathname','sha256','size','contentType'].map(key=>[key,row[key]]))});
    const read=lookup=>privateMedia.get(record,lookup,mediaOptions);
    return preview?adminMediaPreview(read,request,record):adminMediaResponse(read,request,record);
  };
  /** The table manifests of every dealer's Forge materials and versions (at most MAX_MANIFEST_DEALERS dealers, in project order). */
  // Profilerna läses parallellt, åtta åt gången (en läsning per dealer, inte 64 i följd); ordningen är projektets. Ingen
  // cache: en dealers profil kan ändras utan att projektets revision gör det.
  async function tableManifests(value) {
    const rows=(value.dealers??[]).slice(0,MAX_MANIFEST_DEALERS),profiles=[];
    for(let i=0;i<rows.length;i+=8)profiles.push(...await Promise.all(rows.slice(i,i+8).map(row=>profileOf(row.id))));
    return profiles.flatMap(({profile})=>[...(profile.studioMaterials??[]).filter(item=>item.role==='table'&&item.manifest).map(item=>item.manifest),
      ...(profile.studioVersions??[]).map(version=>version.manifests?.table).filter(Boolean)]);
  }
  const materials=({saved,current})=>[...(saved.value.layerAssets??[]).filter(row=>['background','table'].includes(row.role)),...(current.profile.studioMaterials??[])];
  async function sourceMedia(dealerId,id) {
    const row=await repository.getMedia(id);
    if(!row||row.deletion||row.classification?.archived||row.classification?.dealerId!==dealerId||!['video/mp4','video/webm'].includes(row.contentType))
      fail('Videon är inte tillgänglig för denna dealer.','studio_forge_reference_conflict',409);
    return {kind:'video',...Object.fromEntries(['id','sha256','pathname','size','contentType','revision'].map(key=>[key,row[key]]))};
  }
  /**
   * Ta bort (Jakobs beslut Q7): kontrollen visar konsekvensen och ger en token över allt den läste, raderingen kräver
   * samma token. En version är en kandidat som inget spelbord kan använda, men id:t söks ändå i projektet och
   * administrationen. Publicerade paket söks inte: de är frysta med egna referenser och presentationen ligger komprimerad,
   * så en textsökning ser inget, och raderingen tar inga bytes som ett paket kunde sakna. Bara versionen försvinner:
   * klipp, material och filer i Blob rörs inte, och de övriga versionerna numreras om eftersom löpnumret är versionens
   * plats i listan (validateStudioVersions).
   */
  async function removalPlan(dealerId,versionId){
    const {saved,current}=await context(dealerId),versions=current.profile.studioVersions??[],version=versions.find(row=>row.id===versionId);
    if(!version)refuse('Versionen finns inte längre.','studio_forge_version_missing',404);
    const administration=await repository.readDocument('administration'),others=versions.filter(row=>row!==version);
    // Standardbordet läser placeringen ur manifesten. Materialen rörs inte, men en version kan vara ensam om sitt manifest.
    const requires=versionRemovalRequires({version,others,materials:current.profile.studioMaterials??[],project:saved.value,administration:administration?.value});
    const keeps=STUDIO_MATERIAL_ROLES.flatMap(role=>{const row=version[role];return row?.kind==='studio-material'&&!others.some(other=>other[role]?.id===row.id)?[row.label]:[];});
    return {version:{id:version.id,title:version.title,sequence:version.sequence},requires,keeps,source:version.source?.kind??null,
      token:digest(canonicalStudioJson({dealerId,versionId,profile:current.revision,project:saved.revision,administration:administration?.revision??null}))};
  }
  /**
   * Ta bort ett material som är sparat hos dealern (Jakob 7 november 2026: allt ska gå att ta bort). De sparade scener
   * som pekar på det tas bort med det, eller behålls utan det när de bär bordets uppmätta plats (dealer-archive.mjs).
   * Materialet stannar om det självt är ensamt om bordets uppmätta plats, eller om projektet eller ett spelbord pekar på
   * det. Som för en sparad scen rörs inte filerna i Blob.
   */
  async function materialRemovalPlan(dealerId,materialId){
    const {saved,current}=await context(dealerId),materials=current.profile.studioMaterials??[],material=materials.find(row=>row.id===materialId);
    if(!material)refuse('Materialet finns inte längre.','studio_forge_material_missing',404);
    const administration=await repository.readDocument('administration'),rest={...current.profile,studioMaterials:materials.filter(row=>row!==material)};
    const uses=archiveMaterialUses({profiles:[{dealerId,revision:current.revision,profile:rest}],dealers:saved.value.dealers??[],asset:material,project:saved.value,administration:administration?.value});
    const gone=new Set(uses.filter(row=>row.action==='remove').map(row=>row.versionId));
    const tables=placementTables({versions:(rest.studioVersions??[]).filter(row=>!gone.has(row.id)),materials:rest.studioMaterials});
    const blocked=uses.filter(row=>row.action==='blocked');
    const requires=[...(named(saved.value,materialId)?[{code:'material_in_project',text:'Projektet pekar på materialet.'}]:[]),
      ...(named(administration?.value,materialId)?[{code:'material_in_administration',text:'Ett spelbord pekar på materialet.'}]:[]),
      ...(holdsPlacementAlone(material.manifest,tables)
        ?[{code:'material_holds_placement',text:'Materialet är ensamt om Standardbordets uppmätta plats, som nya scener behöver.'}]:[]),
      ...blocked.map(row=>({code:'material_in_archived_scene',text:row.versionId?`Den sparade scenen ${row.name} kan inte släppa materialet: ${row.text}`:row.text}))];
    return {material:{id:material.id,label:material.label,role:material.role},requires,
      archive:uses.filter(row=>row.action!=='blocked').map(({versionId,name,action})=>({versionId,name,action})),
      token:digest(canonicalStudioJson({dealerId,materialId,profile:current.revision,project:saved.revision,administration:administration?.revision??null})),
      next:()=>profileWithoutMaterial(rest,uses,material)};
  }
  /**
   * Töm arkivet (Jakob 7 november 2026): alla dealers sparade scener på en gång, med samma regler som en i taget
   * (archiveClearPlan). Kontrollen ger en token över varje dealers profilrevision, det som tas bort, projektet och
   * administrationen; raderingen kräver samma token. Det som stoppar står kvar och sägs i dialogen.
   */
  async function archivePlan(){
    await ensureReady();
    const saved=await project(),administration=await repository.readDocument('administration'),dealers=[],removed=[],kept=[];
    for(const dealer of (saved.value.dealers??[]).slice(0,MAX_MANIFEST_DEALERS)){
      const current=await profileOf(dealer.id),versions=current.profile.studioVersions??[];
      dealers.push({dealerId:dealer.id,revision:current.revision});
      if(!versions.length)continue;
      const plan=archiveClearPlan({versions,materials:current.profile.studioMaterials??[],project:saved.value,administration:administration?.value});
      const row=version=>({dealerId:dealer.id,dealerName:dealer.label??dealer.id,id:version.id,title:version.title});
      removed.push(...plan.removed.map(row));kept.push(...plan.kept.map(({version,requires})=>({...row(version),requires})));
    }
    return {removed,kept,token:digest(canonicalStudioJson({archive:dealers,removed:removed.map(row=>row.id),project:saved.revision,administration:administration?.revision??null}))};
  }
  return {
    async state(dealerId) {
      const {saved,dealer,current}=await context(dealerId);
      return {dealer,revision:current.revision,versions:current.profile.studioVersions??[],
        materials:materials({saved,current})};
    },
    async createMaterial(dealerId,body,{actor,stillAuthorized,imageBytes,contentType}={}){
      actor=validateActor(actor);
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!['requestId','expectedRevision','label','role','manifest'].includes(key))
        ||!uuid.test(body.requestId)||!Object.hasOwn(body,'expectedRevision')||body.expectedRevision!==null&&(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1)
        ||!STUDIO_MATERIAL_ROLES.includes(body.role)||!imageBytes?.length||imageBytes.length>4*1024*1024)fail('Välj en bild under 4 MB och ange materialets namn och typ.');
      const {expectedRevision,...intent}=body,sha256=digest(imageBytes),requestHash=digest(canonicalStudioJson({...intent,sha256,contentType}));
      const {current}=await context(dealerId),prior=current.profile.studioMaterials?.find(row=>row.id===body.requestId);
      if(prior){if(prior.requestHash!==requestHash)fail('Materialets ID används redan för ett annat underlag.','studio_forge_conflict',409);return {material:prior,revision:current.revision};}
      checkRevision(current,body.expectedRevision);
      if((current.profile.studioMaterials?.length??0)>=200)fail('Dealern har redan 200 materialversioner.');
      const info=await inspectImage(imageBytes,contentType),extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[contentType];
      const material=validateStudioMaterial({kind:'studio-material',id:body.requestId,role:body.role,label:studioText(body.label,120,true),
        pathname:`croupier/media/dealers/${dealerId}/source/studio-material/${body.requestId}/${sha256}.${extension}`,sha256,size:imageBytes.length,contentType,...info,
        manifest:body.manifest,createdAt:now(),requestHash});
      sameManifestIdentity(current.profile,material.manifest);
      await authorized(stillAuthorized);await putImmutable(material.pathname,imageBytes,material);
      return repository.transaction(async()=>{
        await authorized(stillAuthorized);const fresh=await context(dealerId);checkRevision(fresh.current,body.expectedRevision);
        const saved=await saveProfile(dealerId,fresh.current,{...fresh.current.profile,studioMaterials:[...(fresh.current.profile.studioMaterials??[]),material]},actor);
        return {material,revision:saved.revision};
      });
    },
    /**
     * Standardbord (read only): the film bank's standard table graphic for this dealer, matched by sha256
     * against the uploaded table graphics and the V3 manifests of the bank's dealers' materials and versions,
     * and the environment's composition-settings with it. There is one standard table (bord A), so `standard`
     * (read for the table in view) and `bankStandard` are the same standard. `prefill` is
     * the environment as it would be prefilled (no default table graphic and no placement of its own; always
     * with bankStandard), `reset` with Återställ till standarden for the table in view. `table` is the table in view's own placement for the bank
     * (tablePlacementForTable), null without a tableId. Nothing is written: Admin applies either to its own draft and saves it as usual.
     */
    async tableStandard(dealerId,{compositionId=null,tableId=null}={}){
      if(compositionId!==null&&!LANE_ID.test(compositionId)||tableId!==null&&(compositionId===null||!uuid.test(tableId)))fail('Ogiltig miljö eller bordsgrafik.');
      const {saved}=await context(dealerId),value=saved.value,bank=filmBankFor(dealerId,{project:value});
      const manifests=bank?await tableManifests(value):[];
      // One standard table (bord A): the table in view chooses nothing, so the bank's standard is the same read.
      const standard=tableStandardFor({dealerId,project:value,manifests}),bankStandard=standard;
      const lane=compositionId?value.lanes.find(row=>row.id===compositionId):null;
      if(compositionId&&!lane)fail('Miljön finns inte.','forge_version_missing',404);
      const plan=mode=>lane?laneWithTableStandard({project:value,compositionId,dealerId,standard:mode==='prefill'?bankStandard:standard,mode,tableId}):null;
      const prefill=plan('prefill'),reset=plan('reset');
      // The table in view's own placement (Natt, Bläck: bord A recoloured, with a manifest of their bytes), for the scene's table picker.
      const table=tableId?tablePlacementForTable({filmBank:bank,project:value,manifests,tableId}):null;
      return {standard,bankStandard,table,revision:saved.revision,
        prefill:prefill&&prefill.reason===null&&prefill.changed?prefill.lane:null,prefillReason:prefill?.reason??null,
        reset:reset&&reset.reason===null?reset.lane:null,resetReason:reset?.reason??null,
        inUse:Boolean(lane&&usesTableStandard(lane.composition,standard))};
    },
    /**
     * The Standardbord of a film bank (read only), for a /snabb chain whose dealer does not exist yet: the same manifests
     * and the same read as tableStandard. null when the bank has no standard table.
     */
    async bankTableStandard(filmBank){
      await ensureReady();
      const saved=await project();
      return tableStandardForBank({filmBank,project:saved.value,manifests:await tableManifests(saved.value)});
    },
    async materialImage(dealerId,materialId,request){
      const {current}=await context(dealerId),material=current.profile.studioMaterials?.find(row=>row.id===materialId);
      if(!material)fail('Materialversionen finns inte.','forge_version_missing',404);
      return mediaResponse(material,request);
    },
    async create(dealerId,body,{actor,stillAuthorized,imageBytes,contentType}={}) {
      actor=validateActor(actor);
      const allowed=['requestId','expectedRevision','title','description','sourceMediaId','sourceVersionId','framing','backgroundId','tableId','chairId','manifests'];
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!allowed.includes(key))
        ||!uuid.test(body.requestId)||!Object.hasOwn(body,'expectedRevision')||body.expectedRevision!==null&&(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1)) fail('Ogiltigt versionsunderlag.');
      const title=studioText(body.title,120,true),description=studioText(body.description??'',2000),framing=validateStudioFraming(body.framing);
      const sources=[Boolean(imageBytes),Boolean(body.sourceMediaId),Boolean(body.sourceVersionId)].filter(Boolean).length;
      if(sources>1||!sources&&!description&&!STUDIO_MATERIAL_ROLES.some(role=>body[role+'Id']))fail('Välj ett foto, en video, material eller skriv en beskrivning.');
      if([body.sourceMediaId,body.sourceVersionId,body.backgroundId,body.tableId,body.chairId].some(id=>id!==undefined&&id!==null&&!uuid.test(id)))fail('Ogiltig materialreferens.');
      const {expectedRevision,...intent}=body;
      const requestHash=digest(canonicalStudioJson({...intent,imageHash:imageBytes?digest(imageBytes):null,contentType:contentType??null}));
      const {current,saved}=await context(dealerId);
      if(body.manifests!==undefined&&(!body.manifests||typeof body.manifests!=='object'||Array.isArray(body.manifests)))fail('Ogiltiga materialmanifest.');
      const existing=current.profile.studioVersions?.find(row=>row.id===body.requestId);
      if(existing) {if(existing.requestHash!==requestHash)fail('Versions-ID:t används redan för ett annat underlag.','studio_forge_conflict',409);return {version:existing,revision:current.revision};}
      checkRevision(current,body.expectedRevision);
      if((current.profile.studioVersions?.length??0)>=100)fail('Dealern har redan 100 sparade studioversioner.');
      let source=null;
      if(imageBytes) {
        if(!imageBytes.length||imageBytes.length>4*1024*1024)fail('Bilden får vara högst 4 MB.');
        const info=await inspectImage(imageBytes,contentType),sha256=digest(imageBytes);
        const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[contentType];
        source={kind:'image',pathname:`croupier/media/dealers/${dealerId}/source/studio-v3/${body.requestId}/${sha256}.${ext}`,sha256,size:imageBytes.length,contentType,...info};
      } else if(body.sourceMediaId) source=await sourceMedia(dealerId,body.sourceMediaId);
      else if(body.sourceVersionId) {
        const prior=current.profile.studioVersions?.find(row=>row.id===body.sourceVersionId);
        if(!prior)fail('Källversionen finns inte.');
        source=prior.source;
      }
      if(source?.kind==='video'){
        // Measure before the transaction. Neither the browser nor a sidecar can
        // declare a film silent. Copies acquire fresh byte evidence as well.
        const measured=await inspectVideo(source,mediaOptions);
        if(measured.video?.hasAudio===true)fail('Underlagsvideon ska sakna ljudspår. Välj ett tyst klipp.','forge_video_has_audio');
        if(measured.video?.hasAudio!==false)fail('Videons ljudspår kunde inte verifieras. Välj MP4 med fast bildfrekvens.','forge_video_unverified');
        source={...source,width:measured.width,height:measured.height,video:measured.video};
      }
      const layer=role=>{
        const id=body[role+'Id'];if(!id)return null;
        const row=materials({saved,current}).find(asset=>asset.id===id&&asset.role===role);
        if(!row)fail('Materialet finns inte längre i det aktiva biblioteket.','studio_forge_reference_conflict',409);
        return row;
      };
      const selectedMaterials=Object.fromEntries(STUDIO_MATERIAL_ROLES.map(role=>[role,layer(role)]));
      const manifests={...body.manifests};
      for(const [role,material] of Object.entries(selectedMaterials))if(material?.kind==='studio-material'&&material.manifest){
        if(manifests[role]&&canonicalStudioJson(manifests[role])!==canonicalStudioJson(material.manifest))fail('Det uppladdade materialets manifest är oföränderligt. Skapa en ny materialversion.');
        manifests[role]=material.manifest;
      }
      const versions=validateStudioVersions([...(current.profile.studioVersions??[]),{id:body.requestId,standardVersion:3,sequence:(current.profile.studioVersions?.length??0)+1,
        title,description,framing,source,...selectedMaterials,manifests,requestHash,createdAt:now()}]);
      const version=versions.at(-1);
      for(const [role,manifest] of Object.entries(version.manifests)) {
        const material=version[role],expectedKind=role==='source'?(source?.kind==='video'?'dealer-video':'dealer-reference'):role;
        if(!material||manifest.kind!==expectedKind||['sha256','size','contentType','width','height'].some(key=>material[key]!==undefined&&manifest[key]!==material[key])
          ||manifest.video&&['fps','frames','durationMs','hasAudio'].some(key=>material.video?.[key]!==undefined&&manifest.video[key]!==material.video[key]))
          fail('V3-manifestet hör inte till det valda materialets exakta bytes och format.');
        sameManifestIdentity(current.profile,manifest);
      }
      if(imageBytes){await authorized(stillAuthorized);await putImmutable(source.pathname,imageBytes,source);}
      return repository.transaction(async()=>{
        await authorized(stillAuthorized);
        const fresh=await context(dealerId);checkRevision(fresh.current,body.expectedRevision);
        // Reacquire the exact source inside the scope lock: archive/delete/reclassify cannot win between checks and save.
        if(source?.kind==='video'){
          const freshSource=await sourceMedia(dealerId,source.id);
          if(Object.keys(freshSource).some(key=>freshSource[key]!==source[key]))fail('Videon ändrades under sparningen.','studio_forge_reference_conflict',409);
        }
        for(const role of STUDIO_MATERIAL_ROLES) {
          const selected=versions.at(-1)[role];
          if(selected&&!materials(fresh).some(row=>canonicalStudioJson(row)===canonicalStudioJson(selected)))fail('Materialet ändrades under sparningen.','studio_forge_reference_conflict',409);
        }
        const result=await saveProfile(dealerId,fresh.current,{...fresh.current.profile,studioVersions:versions},actor);
        return {version:versions.at(-1),revision:result.revision};
      });
    },
    async removalCheck(dealerId,versionId){return removalPlan(dealerId,versionId);},
    async removeVersion(dealerId,versionId,body,{actor,stillAuthorized}={}){
      actor=validateActor(actor);
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).join()!=='token'||!/^[a-f0-9]{64}$/.test(body.token))fail('Ogiltig begäran.');
      await authorized(stillAuthorized);
      return repository.transaction(async()=>{
        await authorized(stillAuthorized);
        const plan=await removalPlan(dealerId,versionId);
        if(plan.token!==body.token)refuse('Uppgifterna har ändrats. Kontrollera igen.','studio_forge_conflict',409);
        if(plan.requires.length)refuse(plan.requires[0].text,'studio_forge_reference_conflict',409);
        const {current}=await context(dealerId);
        const versions=renumbered(current.profile.studioVersions.filter(row=>row.id!==versionId));
        const result=await saveProfile(dealerId,current,{...current.profile,studioVersions:versions},actor);
        console.info('dealer_studio_version_removed',{dealerId,versionId,actor,revision:result.revision});
        return {removed:versionId,revision:result.revision};
      });
    },
    async materialRemovalCheck(dealerId,materialId){const {next,...plan}=await materialRemovalPlan(dealerId,materialId);return plan;},
    async removeMaterial(dealerId,materialId,body,{actor,stillAuthorized}={}){
      actor=validateActor(actor);
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).join()!=='token'||!/^[a-f0-9]{64}$/.test(body.token))fail('Ogiltig begäran.');
      await authorized(stillAuthorized);
      return repository.transaction(async()=>{
        await authorized(stillAuthorized);
        const plan=await materialRemovalPlan(dealerId,materialId);
        if(plan.token!==body.token)refuse('Uppgifterna har ändrats. Kontrollera igen.','studio_forge_conflict',409);
        if(plan.requires.length)refuse(plan.requires[0].text,'studio_forge_reference_conflict',409);
        const {current}=await context(dealerId),result=await saveProfile(dealerId,current,plan.next(),actor);
        console.info('dealer_studio_material_removed',{dealerId,materialId,actor,versions:plan.archive.length,revision:result.revision});
        return {removed:materialId,revision:result.revision};
      });
    },
    async archiveCheck(){return archivePlan();},
    async clearArchive(body,{actor,stillAuthorized}={}){
      actor=validateActor(actor);
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).join()!=='token'||!/^[a-f0-9]{64}$/.test(body.token))fail('Ogiltig begäran.');
      await authorized(stillAuthorized);
      return repository.transaction(async()=>{
        await authorized(stillAuthorized);
        const plan=await archivePlan();
        if(plan.token!==body.token)refuse('Arkivet har ändrats. Kontrollera igen.','studio_forge_conflict',409);
        const gone=new Set(plan.removed.map(row=>row.id));
        for(const dealerId of new Set(plan.removed.map(row=>row.dealerId))){
          const current=await profileOf(dealerId);
          await saveProfile(dealerId,current,{...current.profile,studioVersions:renumbered(current.profile.studioVersions.filter(row=>!gone.has(row.id)))},actor);
        }
        console.info('dealer_studio_archive_cleared',{actor,removed:plan.removed.length,kept:plan.kept.length});
        return {removed:plan.removed.map(({dealerId,id})=>({dealerId,id})),kept:plan.kept.length};
      });
    },
    async image(dealerId,versionId,request) {
      const {current}=await context(dealerId),source=current.profile.studioVersions?.find(row=>row.id===versionId)?.source;
      if(source?.kind!=='image')fail('Bilden finns inte.','forge_version_missing',404);
      return mediaResponse(source,request);
    },
    async material(dealerId,versionId,role,request,{preview=false}={}) {
      const {current}=await context(dealerId),version=current.profile.studioVersions?.find(row=>row.id===versionId);
      const material=STUDIO_MATERIAL_ROLES.includes(role)?version?.[role]:null;
      if(!material)fail('Materialet finns inte i versionen.','forge_version_missing',404);
      return mediaResponse(material,request,{preview});
    },
  };
}
