import {createMovingDriftController} from '../../../services/game/speech/moving/moving-drift-controller.mjs';
import {createPostgresMovingDriftStore} from '../../../services/game/speech/moving/postgres-moving-drift.mjs';
import {driftError,movingDriftConfiguration,movingDriftConfigurationWithBank,movingDriftDealerProfile} from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {movingSpeechDocumentBanks} from '../../../packages/presentation/server/moving-speech-bank-record.mjs';
import {movingSpeechProfiles} from '../../../packages/presentation/server/moving-speech-endpoints.mjs';
import {publicMovingDriftStatus} from '../../../packages/presentation/contracts/moving-drift/moving-drift-admin.mjs';
import {validateStudioScope} from '../../../packages/studio-registry/server/document-contract.mjs';
import workerRelease from '../../../services/moving-gpu-worker/release.json' with {type:'json'};

const path='/admin-app/api/admin/moving-drift';
export {movingDriftConfiguration as movingDriftAdminConfiguration};

/**
 * The release a profile built from a dealer's row carries: the GPU worker's own (services/moving-gpu-worker/release.json,
 * which the talbank job also binds to). The engine gives a row's profile its CROUPIER_MOVING_SPEECH_RELEASE_SHA256, which
 * tools/tal-status.mjs checks against the same file. The catalogue fingerprint includes it: should the two ever differ,
 * the row dealer's drift only stays unconnected (Sparläge is not offered), it never reaches another endpoint.
 */
export const MOVING_WORKER_RELEASE=workerRelease.releaseSha256;

/**
 * Control state only. N1, same-origin/CSRF, fresh identity and the product mutation
 * lock belong to createStudioAdminApi. Calls also bind to the configured scope.
 * No provider/executor/observer/admission capability is exposed. The browser
 * cannot assert connected: a matching fresh executor lease/readback in SQL is required.
 */
function nativeStore({pool,boDb,environmentId,dealerId}) {
  if(!boDb) return createPostgresMovingDriftStore({pool,environmentId,dealerId});
  return createPostgresMovingDriftStore({environmentId,dealerId,transaction:work=>boDb.transaction(()=>work({
    async query(sql,values=[]) {
      if(sql.startsWith('SET LOCAL ')) {await boDb.exec(sql);return {rows:[]};}
      return {rows:await boDb.prepare(sql).all(...values)};
    },
  }))});
}
const SHA=/^[a-f0-9]{64}$/;
const unconfigured=()=>Object.freeze({handlers:new Map(),gates:new Map(),configured:false});

/**
 * Each request resolves the dealers' effective profiles from the saved project, exactly as the engine does
 * (moving-speech-endpoints.mjs): a dealer's row (dealers[].movingEndpoint) before the variable, so a dealer whose
 * endpoint stands only in its row is offered too. A profile with a 64-hex bankHash is an env bank: its controller is
 * built once. A profile without one ("document", and every row) is the endpoint slot of a document bank: its hash is
 * the project document's dealers[].movingSpeech, read per request (Admin rebuilds banks), and the controller's
 * catalogue is the one the engine builds (movingDriftConfigurationWithBank), so the catalogue fingerprints match.
 * Without an enabled document bank only that dealer is absent (drift_unknown_dealer); the others are unaffected.
 * readProject: () => {value} | null, the saved project; without it neither document slots nor rows are offered.
 * An unreadable project leaves the variable alone: its env banks answer, its document slots are a 503.
 * releaseDigest: the release of a row's profile (MOVING_WORKER_RELEASE).
 */
export function createMovingDriftAdminApi({pool,boDb,scope,env={},readProject,releaseDigest=MOVING_WORKER_RELEASE,
  controllerFactory=createMovingDriftController,storeFactory=nativeStore}={}) {
  scope=validateStudioScope(scope);
  const controllers=new Map(),built=new Map(),documents=typeof readProject==='function';
  let configuration;
  const make=profile=>{
    const controller=controllerFactory({
      store:storeFactory({pool,boDb,environmentId:scope.environment,dealerId:profile.dealerId}),
      profiles:[profile],capabilities:{connected:true,requireExecutor:true},
    });
    if(typeof controller?.status!=='function'||typeof controller?.command!=='function') throw Error('invalid_controller');
    return controller;
  };
  try {
    configuration=movingDriftConfiguration(env);
    if(!configuration) return unconfigured();
    // Drift state is per dealer: one row slot and one-profile catalogue per dealer,
    // as in the game's executor. Each request names its dealer; it is never guessed.
    for(const profile of configuration.profiles) if(SHA.test(profile.bankHash??'')) controllers.set(profile.dealerId,make(profile));
  } catch {
    // Optional configuration/schema must not take unrelated Admin services down.
    // Empty registrations fail closed and are absent from availableActions.
    return unconfigured();
  }
  // With a project reader the variable may be empty: every endpoint can stand in the dealers' rows.
  if(!controllers.size&&!documents) return unconfigured();
  // The dealers this request may address: the effective profiles of the saved project (the row before the variable).
  // An env bank needs its controller; a document slot needs the project reader.
  const resolve=async()=>{
    let project=null,readable=true;
    if(documents) {try {project=(await readProject())?.value??null;} catch {readable=false;}}
    const {configuration:effective}=movingSpeechProfiles({configuration,project,releaseDigest});
    const offered=new Map(effective.profiles.filter(profile=>SHA.test(profile.bankHash??'')?controllers.has(profile.dealerId):documents)
      .map(profile=>[profile.dealerId,profile]));
    return {effective,project,readable,offered};
  };
  // A document slot's controller for the profile and bank the project names now; a new bank, or a new endpoint in the
  // dealer's row, gets a new controller.
  const documentController=(dealerId,effective,project)=>{
    const bank=movingSpeechDocumentBanks(project).banks.get(dealerId);
    if(!bank?.enabled) throw driftError('drift_unknown_dealer',422);
    const profile=movingDriftDealerProfile(movingDriftConfigurationWithBank(effective,dealerId,bank.bankHash),dealerId);
    const key=JSON.stringify(profile&&[profile.id,profile.label,profile.endpointId,profile.releaseDigest,profile.bankHash]);
    const cached=built.get(dealerId);
    if(cached?.key===key) return cached.controller;
    let controller;
    try {controller=make(profile);}
    catch {throw driftError('drift_api_unavailable',503);}
    built.set(dealerId,{key,controller});
    return controller;
  };
  const inScope=context=>context.scope.environment===scope.environment&&context.scope.workspaceId===scope.workspaceId;
  // GET names the dealer in `?dealerId=`, POST in the body. With one profile the
  // dealer may be omitted (unchanged behaviour); with several it is required.
  const target=async(context,write)=>{
    let named=write?context.body?.dealerId:new URL(context.request.url).searchParams.get('dealerId');
    const {effective,project,readable,offered}=await resolve();
    if(named===undefined||named===null) {
      if(offered.size!==1) throw driftError('drift_dealer_required',400);
      [named]=offered.keys();
    }
    if(typeof named!=='string'||!offered.has(named)) throw driftError('drift_unknown_dealer',422);
    if(SHA.test(offered.get(named).bankHash??'')) return controllers.get(named);
    if(!readable) throw driftError('drift_store_unavailable',503);
    return documentController(named,effective,project);
  };
  const run=async(context,write)=>{
    if(!inScope(context)) throw Object.assign(new Error('Access denied'),{statusCode:403});
    const controller=await target(context,write);
    if(!write) return publicMovingDriftStatus(await controller.status());
    const {dealerId:_dealer,...command}=context.body;
    return publicMovingDriftStatus(await controller.command(command));
  };
  return Object.freeze({configured:true,
    handlers:new Map([['GET '+path,context=>run(context,false)],['POST '+path,context=>run(context,true)]]),
    gates:new Map([['moving-drift-control',inScope]]),
  });
}
