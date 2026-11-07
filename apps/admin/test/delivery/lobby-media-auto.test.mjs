// tools/lobby-media-auto.mjs: lists a company's dealers and where their lobbymedia stand, and with --apply makes the
// missing ones through Admin's automatic route. Admin and the catalogue are stand-ins; the flow and output are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogDealers,lobbyMediaAutoCredentials,lobbyMediaAutoLines,parseLobbyMediaAutoArguments,runLobbyMediaAuto,runLobbyMediaAutoCli} from '../../../../tools/lobby-media-auto.mjs';

const origin='https://admin.example.invalid';
const base=['--origin',origin,'--operator','jakobsspel','--user-env','FIXTURE_ADMIN_USER','--password-env','FIXTURE_ADMIN_PASS'];
const login={user:'fixture-admin',pass:'fixture-pass-not-real'};
const catalog={schemaVersion:1,operator:{slug:'jakobsspel',name:'Jakobsspel'},packageRevision:3,rooms:[
  {id:'palma',name:'Palma',dealers:[{id:'robot',label:'Robot'},{id:'kevin-v3',label:'Kevin V3'}],portraits:[{id:'kevin-v3',still:'s',loop:null}]},
  {id:'loungen',name:'Loungen',dealers:[{id:'platshallare',label:'Platshållare'},{id:'robot',label:'Robot'},{id:'kevin-v3',label:'Kevin V3'}]}]};
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...headers}});
function admin({status={robot:'missing','kevin-v3':'current',platshallare:'unavailable'},apply=()=>({}),loginStatus=200}={}) {
  const calls=[];
  const fetchImpl=async(url,init)=>{
    const path=new URL(url).pathname,body=init.body?JSON.parse(init.body):undefined;
    calls.push({path,method:init.method,body,cookie:init.headers.cookie??null,origin:init.headers.origin});
    if(path==='/admin-app/api/auth/login')return loginStatus===200?json({ok:true,username:'fixture-admin',role:'admin'},200,{'set-cookie':'bo_jwt=fixture-session; Path=/; HttpOnly'}):json({error:'studio_login_required'},loginStatus);
    if(path==='/api/operators/jakobsspel/rooms')return json(catalog);
    if(path==='/admin-app/api/dealers/lobby-media/auto'){
      if(!(body.dealerId in status))return json({error:'lobby_media_dealer_missing',code:'lobby_media_dealer_missing'},404);
      if(body.dryRun)return json({ok:true,dealerId:body.dealerId,status:status[body.dealerId],changed:false,dryRun:true});
      const answer=apply(body.dealerId,calls.filter(row=>row.body&&!row.body.dryRun&&row.body.dealerId===body.dealerId).length);
      return answer instanceof Response?answer:json({ok:true,dealerId:body.dealerId,status:'current',changed:true,still:{label:'Robot · lobbybild v1'},loop:{label:'Robot · lobbyloop v1'},...answer});
    }
    return json({error:'not_found'},404);
  };
  return {calls,fetchImpl};
}

test('arguments: a dry run unless --apply, an exact HTTPS origin and named login variables',()=>{
  const options=parseLobbyMediaAutoArguments(base);
  assert.deepEqual(options,{help:false,origin,operator:'jakobsspel',dealers:[],envFile:null,userEnv:'FIXTURE_ADMIN_USER',passwordEnv:'FIXTURE_ADMIN_PASS',dryRun:true});
  assert.equal(parseLobbyMediaAutoArguments([...base,'--apply']).dryRun,false);
  assert.deepEqual(parseLobbyMediaAutoArguments([...base.slice(0,2),...base.slice(4),'--dealer','robot','--dealer','robot']).dealers,['robot']);
  for(const argv of [[...base,'--apply','--dry-run'],['--origin','http://admin.example.invalid',...base.slice(2)],['--origin',origin+'/admin',...base.slice(2)],
    [...base.slice(0,2),...base.slice(4)],['--origin',origin,'--operator','Jakobs Spel',...base.slice(4)],[...base.slice(0,6)],[...base,'--dealer','Robot'],[...base,'extra']])
    assert.throws(()=>parseLobbyMediaAutoArguments(argv),/lobby_media_auto_usage/);
});

test('the login is read from the named variables, the env file first',async()=>{
  const options={...parseLobbyMediaAutoArguments(base),envFile:'.env.local'};
  const readText=async()=>'FIXTURE_ADMIN_USER=fixture-admin\nFIXTURE_ADMIN_PASS="fixture-pass-not-real"\n';
  assert.deepEqual(await lobbyMediaAutoCredentials(options,{readText,env:{FIXTURE_ADMIN_USER:'other'}}),login);
  assert.deepEqual(await lobbyMediaAutoCredentials({...options,envFile:null},{env:{FIXTURE_ADMIN_USER:'a',FIXTURE_ADMIN_PASS:'b'}}),{user:'a',pass:'b'});
  await assert.rejects(lobbyMediaAutoCredentials({...options,envFile:null},{env:{}}),/lobby_media_auto_login_missing/);
  await assert.rejects(lobbyMediaAutoCredentials(options,{readText:async()=>{throw new Error('ENOENT');}}),/lobby_media_auto_env_file_unreadable/);
});

test('a dry run lists every dealer at the company\'s rooms once and writes nothing',async()=>{
  const a=admin(),result=await runLobbyMediaAuto(parseLobbyMediaAutoArguments(base),login,{fetchImpl:a.fetchImpl});
  assert.deepEqual(result.rows.map(row=>[row.id,row.status]),[['robot','missing'],['kevin-v3','current'],['platshallare','unavailable']]);
  assert.ok(a.calls.filter(row=>row.path.endsWith('/auto')).every(row=>row.body.dryRun===true),'only dry runs');
  assert.ok(a.calls.filter(row=>row.path.startsWith('/admin-app/api/dealers')).every(row=>row.cookie==='bo_jwt=fixture-session'&&row.origin===origin));
  assert.deepEqual(result.republish,['Loungen'],'Kevin V3 is bound, published at Palma but not yet at Loungen');
  const lines=lobbyMediaAutoLines(result);
  assert.deepEqual(lines,[
    'lobby-media-auto: https://admin.example.invalid, bolag jakobsspel, provkörning (--dry-run), inget skrivs',
    '  robot (Robot): saknas, skulle skapas med --apply',
    '  kevin-v3 (Kevin V3): aktuell',
    '  platshallare (Platshållare): ingen grundloop',
    'summa: 0 skapade, 1 saknas, 1 aktuella, 0 inaktuella, 1 utan grundloop, 0 misslyckades',
    'publicera om så lobbyn visar lobbymedia: Loungen']);
  assert.ok(!lines.join('\n').includes(login.pass)&&!lines.join('\n').includes('fixture-session'),'no login or session in the output');
});

test('--apply makes only the missing ones, one at a time, once more when the engine is busy, and names the rooms to publish',async()=>{
  const sleeps=[];
  const a=admin({apply:(_dealer,n)=>n===1?json({error:'lobby_media_busy',code:'lobby_media_busy'},503):{}});
  const result=await runLobbyMediaAuto(parseLobbyMediaAutoArguments([...base,'--apply']),login,{fetchImpl:a.fetchImpl,sleep:async ms=>sleeps.push(ms)});
  assert.deepEqual(a.calls.filter(row=>row.path.endsWith('/auto')&&!row.body.dryRun).map(row=>row.body),[{dealerId:'robot'},{dealerId:'robot'}]);
  assert.deepEqual(sleeps,[20_000]);
  assert.deepEqual(result.republish,['Palma','Loungen']);
  const lines=lobbyMediaAutoLines(result);
  assert.equal(lines[1],'  robot (Robot): skapad ur grundloopen (Robot · lobbybild v1, Robot · lobbyloop v1)');
  assert.equal(lines.at(-2),'summa: 1 skapade, 0 saknas, 1 aktuella, 0 inaktuella, 1 utan grundloop, 0 misslyckades');
});

test('a dealer that fails is reported with its code and the run ends with 1; a refused login ends with 2',async()=>{
  const a=admin({apply:()=>json({error:'lobby_media_not_applicable',code:'lobby_media_not_applicable'},422)}),out=[],err=[];
  const code=await runLobbyMediaAutoCli([...base,'--apply'],{fetchImpl:a.fetchImpl,env:{FIXTURE_ADMIN_USER:login.user,FIXTURE_ADMIN_PASS:login.pass},log:line=>out.push(line),error:line=>err.push(line),sleep:async()=>{}});
  assert.equal(code,1);assert.equal(out[1],'  robot (Robot): saknas, misslyckades (lobby_media_not_applicable)');
  const refused=admin({loginStatus:401});
  assert.equal(await runLobbyMediaAutoCli(base,{fetchImpl:refused.fetchImpl,env:{FIXTURE_ADMIN_USER:login.user,FIXTURE_ADMIN_PASS:login.pass},log:line=>out.push(line),error:line=>err.push(line)}),2);
  assert.match(err.at(-1),/nekad \(studio_login_required, 401\)/);
  assert.equal(await runLobbyMediaAutoCli(['--apply'],{log:()=>{},error:line=>err.push(line)}),2);
  assert.ok(!err.join('\n').includes(login.pass));
  assert.deepEqual(catalogDealers({rooms:[{id:'a',name:'A',dealers:[{id:'Ogiltig'},{id:'nora',label:'Nora'}]}]}).map(row=>row.id),['nora']);
});
