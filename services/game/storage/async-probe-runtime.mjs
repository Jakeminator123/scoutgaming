// PostgreSQL implementation; explicit schema is installed before service initialization.
import { randomUUID } from 'node:crypto';
import { probePolicy } from '../../../packages/presentation/contracts/probe-policy.mjs';
import { requestProductProbe } from '../../../packages/director/product-probe.mjs';

// Kept for the shared camera/chat policy and evidence-memory boundary. Old tabs
// cannot start or acknowledge the retired Astrid initiative after deployment.
const retired = async () => { throw Object.assign(new Error('probe_retired'), { code: 'probe_retired', statusCode: 410 }); };
export function createProbeRuntime({ store, projectStore, settingsProvider,
  decide = requestProductProbe, now = Date.now } = {}) {
  const load = async () => { const project = await projectStore.load(); return { policy: probePolicy(project), revision: project.revision }; };
  const cancel = async scope => { await store.activity(scope); };
  return {
    cancel, config: load,
    async inspect(scope) { const {policy,revision}=await load(); return {...(await store.inspect(scope,policy)),policy,revision}; },
    async presence(scope, body, owner) {
      const config = await load();
      (await store.observe(scope,{...config,owner,tab:body.tab,flags:body.flags,activity:body.activity===true}));
      return {...(await store.inspect(scope,config.policy)),...config};
    },
    async forget(scope, factId) { await store.forget(scope,factId); },
    run: retired,
    test: retired,
    receipt: retired,
    async rememberMessage(scope, requestId, text, generation) {
      generation ??= await store.generation(scope);
      const config=await load();
      if(!config.policy.memoryEnabled || config.policy.mode==='off')return;
      if((await store.message(scope,requestId,text,generation))===false)return;
      const job=(await store.extraction(scope,config.policy));if(!job)return;
      // User-only extraction is outside the response's critical path. Generation
      // and epoch are rechecked on commit, including a concurrent Forget.
      let sources=job.sources;
      while(sources.reduce((sum,row)=>sum+row.text.length,0)>8000)sources=sources.slice(1);
      try {
        const result=await decide({version:1,requestId:randomUUID(),purpose:'extract',model:config.policy.model,reasoning:config.policy.reasoning,
          context:{now:now(),sources}},settingsProvider());
        const latest=await load();
        if(latest.revision===config.revision&&latest.policy.memoryEnabled)(await store.saveExtraction(scope,job,result.facts,latest.policy));
      } catch { /* No facts are safer than an uncertain or failed extraction. */ }
    },
    async completedRound(scope, evidence, generation) { generation ??= await store.generation(scope); const {policy}=await load();(await store.completedRound(scope,evidence,policy,generation)); },
  };
}
