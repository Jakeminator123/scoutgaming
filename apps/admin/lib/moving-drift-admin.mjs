import {createMovingDriftController} from '../../../services/game/speech/moving/moving-drift-controller.mjs';
import {createPostgresMovingDriftStore} from '../../../services/game/speech/moving/postgres-moving-drift.mjs';
import {driftError,movingDriftConfiguration,movingDriftConfigurationWithBank,movingDriftDealerProfile} from '../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {movingSpeechDocumentBanks} from '../../../packages/presentation/server/moving-speech-bank-record.mjs';
import {publicMovingDriftStatus} from '../../../packages/presentation/contracts/moving-drift/moving-drift-admin.mjs';
import {validateStudioScope} from '../../../packages/studio-registry/server/document-contract.mjs';

const path='/admin-app/api/admin/moving-drift';
export {movingDriftConfiguration as movingDriftAdminConfiguration};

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
 * A profile with a 64-hex bankHash is an env bank: its controller is built once. A profile without one
 * (for example "document") is the endpoint slot of a document bank: its hash is the project document's
 * dealers[].movingSpeech, read per request (Admin rebuilds banks), and the controller's catalogue is the
 * one the engine builds (movingDriftConfigurationWithBank), so the catalogue fingerprints match. Without
 * an enabled document bank only that dealer is absent (drift_unknown_dealer); the others are unaffected.
 * readProject: () => {value} | null, the saved project; without it document slots are not offered.
 */
export function createMovingDriftAdminApi({pool,boDb,scope,env={},readProject,controllerFactory=createMovingDriftController,
  storeFactory=nativeStore}={}) {
  scope=validateStudioScope(scope);
  const controllers=new Map(),slots=new Map(),built=new Map();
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
    for(const profile of configuration.profiles) {
      if(SHA.test(profile.bankHash??'')) controllers.set(profile.dealerId,make(profile));
      else if(typeof readProject==='function') slots.set(profile.dealerId,profile);
    }
  } catch {
    // Optional configuration/schema must not take unrelated Admin services down.
    // Empty registrations fail closed and are absent from availableActions.
    return unconfigured();
  }
  if(!controllers.size&&!slots.size) return unconfigured();
  const dealerIds=new Set([...controllers.keys(),...slots.keys()]);
  // A document slot's controller for the bank the project names now; a new bank gets a new controller.
  const documentController=async dealerId=>{
    let project;
    try {project=(await readProject())?.value??null;} catch {throw driftError('drift_store_unavailable',503);}
    const bank=movingSpeechDocumentBanks(project).banks.get(dealerId);
    if(!bank?.enabled) throw driftError('drift_unknown_dealer',422);
    const cached=built.get(dealerId);
    if(cached?.bankHash===bank.bankHash) return cached.controller;
    let controller;
    try {controller=make(movingDriftDealerProfile(movingDriftConfigurationWithBank(configuration,dealerId,bank.bankHash),dealerId));}
    catch {throw driftError('drift_api_unavailable',503);}
    built.set(dealerId,{bankHash:bank.bankHash,controller});
    return controller;
  };
  const inScope=context=>context.scope.environment===scope.environment&&context.scope.workspaceId===scope.workspaceId;
  // GET names the dealer in `?dealerId=`, POST in the body. With one profile the
  // dealer may be omitted (unchanged behaviour); with several it is required.
  const target=async(context,write)=>{
    let named=write?context.body?.dealerId:new URL(context.request.url).searchParams.get('dealerId');
    if(named===undefined||named===null) {
      if(dealerIds.size!==1) throw driftError('drift_dealer_required',400);
      [named]=dealerIds;
    }
    if(typeof named!=='string'||!dealerIds.has(named)) throw driftError('drift_unknown_dealer',422);
    return controllers.get(named)??documentController(named);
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
