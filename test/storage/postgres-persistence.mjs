import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { randomUUID, randomBytes, scryptSync } from 'node:crypto';
import { createHash, createHmac } from 'node:crypto';
import { createPostgresStore } from '../../services/game/storage/postgres-store.mjs';
import { postgresStatement,validateGameConnection } from '../../packages/storage/server/postgres-store.mjs';
import { createStudioRepository } from '../../packages/studio-registry/server/document-repository.mjs';
import { createStudioDocumentApi } from '../../apps/admin/lib/studio-document-api.mjs';
import { createPostgresNativeTableCommand } from '../../services/game/games/blackjack/native/postgres-native-table.mjs';
import { createPlayerAdministration } from '../../packages/storage/server/player-administration.mjs';
import { playerAuth } from '../../services/game/storage/async-player-auth.mjs';
import { craigIdentity } from '../../packages/studio-access/server/craig-identity.mjs';
import { installBoAuthEpoch } from '../../packages/studio-access/server/bo-auth-epoch.mjs';
import { createPlayerChatMemory } from '../../services/game/storage/async-player-chat-memory.mjs';
import { createPlayerProbeStore } from '../../services/game/storage/async-player-probe-store.mjs';
import { createDefaultProbePolicy } from '../../packages/presentation/contracts/probe-policy.mjs';
import { installPartnerApi } from '../../services/game/storage/async-partner-api.mjs';
import { depositAmount } from '../../services/game/storage/deposit-amount.mjs';
import { createPgliteStore, WITH_API_KEY_OPERATOR } from '../fixtures/pglite-pool.mjs';
import { command as shoeCommand, newGame } from '../../services/game/games/blackjack/native/shoe-game.mjs';

async function invoke(handler,url,{cookie='',body='',headers={},method='GET'}={}){
  const target=new URL(url),req={url:target.pathname+target.search,method,headers:{host:target.host,cookie,...headers},socket:{encrypted:true,remoteAddress:'127.0.0.1'},async *[Symbol.asyncIterator](){if(body)yield body;}};
  const response={writeHead(status,headers={}){this.status=status;this.headers=headers;},end(body=''){this.body=body;}};
  await handler(req,response,target.pathname);return response;
}

test('Postgres SQL binds parameters, preserves quoted punctuation and rejects SQLite schema SQL',()=>{
  assert.equal(postgresStatement("SELECT '?' AS literal FROM players WHERE id=? AND name='a''?b'"),"SELECT '?' AS literal FROM players WHERE id=$1 AND name='a''?b'");
  assert.equal(postgresStatement('INSERT INTO x VALUES (?) ON CONFLICT DO NOTHING'),'INSERT INTO x VALUES ($1) ON CONFLICT DO NOTHING');
  assert.equal(postgresStatement('SELECT player_id AS playerId FROM players'),'SELECT player_id AS "playerId" FROM players');
  assert.throws(()=>postgresStatement('PRAGMA table_info(players)'),/SQLite/);
  assert.throws(()=>validateGameConnection('postgresql://u:p@host/game?sslmode=disable'),/TLS/);
  assert.throws(()=>validateGameConnection('postgresql://other:other@ep.example/game?sslmode=require','postgresql://zones:p@ep-pooler.example/game?sslmode=require'),/separate/);
});

test('Postgres facade shares nested work on one client and rolls back on failure',async()=>{
  const statements=[],client={async query(sql){statements.push(sql);return{rows:[{n:'1'}],fields:[{name:'n',dataTypeID:20}],rowCount:1};},release(){statements.push('release');}};
  const pool={async connect(){return client;},async query(sql){return client.query(sql);},async end(){}};
  const store=createPostgresStore({pool});
  assert.equal((await store.db.prepare("SELECT '?' AS literal FROM players WHERE id=?").get('qa')).n,1);
  assert.ok(statements.includes("SELECT '?' AS literal FROM croupier_game.players WHERE id=$1"));
  statements.length=0;
  await assert.rejects(store.db.transaction(async()=>{await store.boDb.transaction(async()=>store.boDb.prepare('SELECT id FROM users').get());throw Error('fixture failure');}),/fixture failure/);
  assert.equal(statements.filter(sql=>sql.startsWith('BEGIN;')).length,1);assert.ok(statements.includes('ROLLBACK'));assert.equal(statements.at(-1),'release');
  await assert.rejects(store.db.exec('BEGIN IMMEDIATE'),/transaction/);
  await assert.rejects(store.db.transaction(async()=>{try{await store.db.transaction(async()=>{throw Error('caught inner failure');});}catch{}}),/caught inner failure/);
});

test('memory transaction takes the game lock before the canonical Studio lock and uses one client',async()=>{
  const statements=[],client={async query(sql,values=[]){statements.push({sql,values});return{rows:[],fields:[],rowCount:0};},release(){}};
  let connects=0;
  const pool={async connect(){connects++;return client;},query(){throw Error('No query may bypass the transaction');}};
  const {db}=createPostgresStore({pool}),studioScope={workspaceId:'croupier',environment:'production'};
  await db.transaction(async()=>{
    await db.prepare("SELECT value FROM croupier_studio.documents WHERE environment_id=? AND workspace_id=? AND kind='project'").get('production','croupier');
    await db.transaction(async()=>db.prepare('SELECT 1 FROM player_chat_memory_profiles').get(),{studioScope});
  },{studioScope});
  const expected=createHash('sha256').update('croupier-studio\0{"environment":"production","workspaceId":"croupier"}').digest();
  assert.equal(connects,1);
  assert(statements[0].sql.endsWith('; SELECT pg_advisory_xact_lock(1129467984)'));
  assert.deepEqual(statements[1],{sql:'SELECT pg_advisory_xact_lock($1::integer, $2::integer)',values:[expected.readInt32BE(0),expected.readInt32BE(4)]});
  assert(statements[2].sql.includes('FROM croupier_studio.documents'));
  assert.equal(statements.filter(({sql})=>sql.includes('pg_advisory_xact_lock')).length,2);
  assert.equal(statements.at(-1).sql,'COMMIT');
});

test('nested Studio lock escalation or scope mismatch rolls back instead of reversing lock order',async()=>{
  const statements=[],client={async query(sql){statements.push(sql);return{rows:[],fields:[],rowCount:0};},release(){}};
  const {db}=createPostgresStore({pool:{connect:async()=>client,query:sql=>client.query(sql)}});
  const scope={environment:'production',workspaceId:'croupier'};
  for(const outer of [{},{studioScope:scope}]){
    statements.length=0;
    await assert.rejects(db.transaction(async()=>{
      try{await db.transaction(()=>assert.fail('Rejected nested callback must not run'),{studioScope:{...scope,workspaceId:'other'}});}catch{}
    },outer),/Studio transaction scope mismatch/);
    assert(statements.includes('ROLLBACK'));assert(!statements.includes('COMMIT'));
  }
});

test('nested scoped memory cannot escalate from a Studio-only transaction to the game lock',async()=>{
  const statements=[],client={async query(sql){statements.push(sql);return{rows:[],fields:[],rowCount:0};},release(){}};
  const {db}=createPostgresStore({pool:{connect:async()=>client,query:sql=>client.query(sql)}});
  const studioScope={environment:'production',workspaceId:'croupier'};
  for(const nested of [{studioScope},{}]){
    statements.length=0;
    await assert.rejects(db.transaction(async()=>{
      try{await db.transaction(()=>assert.fail('Escalated callback must not run'),nested);}catch{}
    },{studioScope,serialize:false}),/Studio transaction lock escalation/);
    assert(statements.includes('ROLLBACK'));assert(!statements.includes('COMMIT'));
    assert(!statements.some(sql=>sql.includes('1129467984')));
  }
});

test('native project PUT and scoped memory serialize game then Studio without cross-client deadlock',{timeout:3000},async t=>{
  const holders=new Map(),waiting=new Map(),trace=[];
  const nativeSaving=Promise.withResolvers(),chatAttempted=Promise.withResolvers();
  let connects=0;
  function grant(client,key){holders.set(key,client);trace.push(`acquire:${client}:${key}`);}
  async function lock(client,key){
    trace.push(`request:${client}:${key}`);
    if(client===2)chatAttempted.resolve();
    if(holders.has(key)&&holders.get(key)!==client){
      await new Promise((resolve,reject)=>{const queue=waiting.get(key)??[];queue.push({client,resolve,reject});waiting.set(key,queue);});
    }else grant(client,key);
  }
  function unlock(client){
    for(const [key,owner] of holders){
      if(owner!==client)continue;
      holders.delete(key);const next=waiting.get(key)?.shift();
      if(next){grant(next.client,key);next.resolve();}
    }
  }
  t.after(()=>{for(const queue of waiting.values())for(const item of queue)item.reject(Error('Fixture closed'));});
  const pool={query(){throw Error('Query bypassed transaction');},async connect(){
    const client=++connects;
    return {release(){assert(![...holders.values()].includes(client),'Connection released while holding a lock');},async query(sql,values=[]){
      if(sql==='COMMIT'||sql==='ROLLBACK')unlock(client);
      else if(sql.includes('pg_advisory_xact_lock(1129467984)'))await lock(client,'game');
      else if(sql.includes('pg_advisory_xact_lock($1::integer, $2::integer)'))await lock(client,`studio:${values.join(':')}`);
      return {rows:[],fields:[],rowCount:0,command:sql};
    }};
  }};
  const store=createPostgresStore({pool}),studioScope={environment:'test',workspaceId:'native-lock-order'};
  const repository=createStudioRepository({pool,scope:studioScope}),origin='https://admin.example.invalid';
  const api=createStudioDocumentApi({repository,
    config:{scope:studioScope,apiBase:'/api/admin',allowedOrigins:[origin,'https://studio.example.invalid'],publicHosts:['admin.example.invalid','studio.example.invalid']},
    authorize:async()=>({user:'synthetic-admin',role:'admin',scope:studioScope}),validateProjectBindings:async()=>{},
    // The native runtime keeps the auth/game transaction outside the separate
    // Studio repository connection. Moving Studio onto that outer client would
    // make its own repository connection wait forever for the same lock.
    mutationTransaction:work=>store.boDb.transaction(work),
    // load: the PUT reads the saved project inside the mutation to carry the server-owned dealers[].movingSpeech back.
    gamePolicy:{projectStore:()=>({load:async()=>null,async save(project,expectedRevision){
      assert.equal(expectedRevision,'before');nativeSaving.resolve();await chatAttempted.promise;
      return repository.transaction(async()=>{trace.push('native:saved');return {...project,revision:'after'};});
    }})},
  });
  const native=api.handle(new Request(origin+'/api/project',{method:'PUT',
    headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},
    body:JSON.stringify({project:{},expectedRevision:'before'})}));
  const early=await Promise.race([nativeSaving.promise.then(()=>null),native]);
  if(early)assert.fail(`Native fixture returned before save: ${early.status} ${await early.text()}`);
  const memory=store.db.transaction(async()=>{trace.push('memory:read');},{studioScope});
  const [response]=await Promise.all([native,memory]);
  assert.equal(response.status,200);assert.equal((await response.json()).project.revision,'after');
  assert.equal(connects,3,'Native auth, native Studio and concurrent memory each use their own client');
  assert(trace.indexOf('native:saved')<trace.indexOf('memory:read'));
  for(const client of [1,2])assert(trace.includes(`acquire:${client}:game`));
  assert(trace.indexOf('acquire:2:game')<trace.findIndex(event=>event.startsWith('acquire:2:studio:')));
  assert.equal(holders.size,0);
});

test('Postgres partner sessions require a current internal-wallet authority and fail closed',async()=>{
  const db={prepare(sql){return{async get(){return sql.includes('FROM player_sessions')?{player_id:'synthetic-player',source_stamp:'partner:synthetic-key'}:sql.includes('FROM players')?{status:'active'}:undefined;},async run(){return{changes:1};}};},async transaction(work){return work();}};
  let key={id:'synthetic-key',revoked_at:null,wallet_url:null};
  // This unstamped session is a legacy partner session, which the product refuses; enable it here to test the authority check alone.
  const auth=playerAuth(db,()=>{throw Error('unexpected creation');},null,{partnerAuthority:async()=>key,allowLegacyPartnerSessions:true});
  const request={headers:{cookie:'player_session='+ 'a'.repeat(64)},socket:{}},claims={sub:'synthetic-player',partner:'synthetic-key'};
  assert.equal(await auth.user(request),'synthetic-player');assert.match(await auth.fromPartner(request,claims),/^player_session=/);
  for(const denied of [null,{...key,id:'another-key'},{...key,revoked_at:'revoked'},{...key,wallet_url:'https://wallet.example.invalid'}]){
    key=denied;assert.equal(await auth.user(request),null);await assert.rejects(auth.fromPartner(request,claims),/unavailable/);
  }
  assert.equal(await playerAuth(db,()=>{}).user(request),null);
  const broken=playerAuth(db,()=>{},null,{partnerAuthority:async()=>{throw Error('synthetic transport failure');}});
  await assert.rejects(broken.user(request),/transport failure/,'a failed authority lookup cannot fall back to guest access');
});

test('demo deposit amounts accept whole cents and normalize binary noise within each route limit',()=>{
  for(const value of [0,-1,0.001,1.001,NaN,Infinity,'1.01',100000.01]) assert.equal(depositAmount(value),null);
  for(const value of [0.01,1.01,1.15,100000]) assert.equal(depositAmount(value),value);
  assert.equal(depositAmount(0.1+0.2),0.3);
  const native={min:1,max:100_000_000};
  for(const value of [0.99,1.001,100_000_000.01]) assert.equal(depositAmount(value,native),null);
  for(const value of [1,1.01,100_000_000]) assert.equal(depositAmount(value,native),value);
});

test('both partner deposit routes reject sub-cent amounts and journal exactly the credited cents',async t=>{
  const store=await createPgliteStore();t.after(()=>store.close());
  const {db,boDb}=store,origin='https://wallet.example.invalid';
  const partner=installPartnerApi({db,boDb,shoeCommand,newGame,
    getPlayer:id=>db.prepare('SELECT * FROM players WHERE id=?').get(id),
    logTx:(id,type,amount,currency,meta)=>db.prepare('INSERT INTO transactions(player_id,type,amount,currency,meta,at) VALUES(?,?,?,?,?,?)').run(id,type,amount,currency,meta,new Date().toISOString()),
    jwtSign:()=> 'synthetic',publicUrl:origin,root:'.'});
  const key=await partner.keys.create({name:'Synthetic wallet',scopes:['wallet']},null);
  async function signed(input){
    const path='/api/v1/demo-credit',body=JSON.stringify(input),ts=String(Math.floor(Date.now()/1000));
    const response=await invoke(partner.handle,origin+path,{method:'POST',body,headers:{'x-api-key':key.key,'x-timestamp':ts,
      'x-signature':createHmac('sha256',key.secret).update(`${ts}.POST.${path}.${body}`).digest('hex')}});
    return {status:response.status,...JSON.parse(response.body)};
  }
  for(const route of ['admin','partner']){
    const playerId='synthetic-'+route;
    const credit=amount=>route==='admin'?partner.keys.credit(key.id,{playerId,amount}):signed({playerId,amount});
    for(const amount of [1.001,0.001,0,-1,100000.01,'1.01']){
      if(route==='admin') await assert.rejects(credit(amount),/whole cents/);
      else assert.equal((await credit(amount)).status,400);
    }
    assert.equal(await db.prepare('SELECT player_id FROM partner_players WHERE key_id=? AND partner_player=?').get(key.id,playerId),undefined);
    let expected=0;
    for(const amount of [0.01,1.01,1.15,0.1+0.2,100000]){
      const result=await credit(amount),normalized=Math.round(amount*100)/100;
      expected=Math.round((expected+normalized)*100)/100;
      assert.equal(result.balance,expected);if(route==='partner') assert.equal(result.status,200);
      const mapping=await db.prepare('SELECT player_id FROM partner_players WHERE key_id=? AND partner_player=?').get(key.id,playerId);
      const ledger=await db.prepare("SELECT amount FROM transactions WHERE player_id=? AND type='deposit' ORDER BY id DESC LIMIT 1").get(mapping.player_id);
      assert.equal(ledger.amount,normalized);
      assert.equal((await db.prepare('SELECT balance FROM players WHERE id=?').get(mapping.player_id)).balance,expected);
    }
  }
});

for (const bound of [false, true]) test(`signed partner history compares ISO instants and preserves scope (company column: ${bound})`, async t => {
  const store = await createPgliteStore(bound ? { migrations: WITH_API_KEY_OPERATOR } : undefined);
  t.after(() => store.close());
  const { db, boDb } = store;
  const forbidden = () => assert.fail('History must not reach play, auth token creation, or money writes');
  const partner = installPartnerApi({ db, boDb, shoeCommand: forbidden, newGame: forbidden,
    getPlayer: forbidden, logTx: forbidden, jwtSign: forbidden, publicUrl: 'https://partner.example.invalid' });
  async function seedKey(name, scopes, operatorId) {
    const id = randomUUID(), key = `synthetic-${id}`, secret = `synthetic-secret-${id}`;
    await boDb.prepare(`INSERT INTO api_keys (id,name,key,secret,scopes,created_at${bound ? ',operator_id' : ''}) VALUES (?,?,?,?,?,?${bound ? ',?' : ''})`)
      .run(id, name, key, secret, JSON.stringify(scopes), '2026-11-03T00:00:00.000Z', ...(bound ? [operatorId] : []));
    return { id, key, secret };
  }
  const key = await seedKey('Synthetic history', ['history'], 'history-company');
  const otherKey = await seedKey('Other company history', ['history'], 'other-company');
  const noHistory = await seedKey('No history scope', ['lobby'], 'history-company');
  await db.prepare('INSERT INTO players (id,name,currency,balance,created_at) VALUES (?,?,?,?,?)')
    .run('history-player', 'Synthetic', 'EUR', 0, '2026-11-03T00:00:00.000Z');
  const samples = [
    ['before', '2026-11-03T00:59:59.999Z'], ['boundary', '2026-11-03T01:00:00.000Z'],
    ['after', '2026-11-03T01:00:00.001Z'], ['last', '2026-11-03T01:00:00.999Z'], ['next', '2026-11-03T01:00:01.000Z'],
  ];
  async function seed(owner, playerId, requestId, at) {
    await db.prepare('INSERT INTO partner_rounds (key_id,player_id,partner_player,op,request_id,view,at) VALUES (?,?,?,?,?,?,?)')
      .run(owner.id, 'history-player', playerId, 'start', requestId, JSON.stringify({ phase: 'settled' }), at);
  }
  for (const [requestId, at] of samples) await seed(key, 'same-external-id', requestId, at);
  await seed(key, 'other-player', 'other-player', samples[1][1]);
  await seed(otherKey, 'same-external-id', 'other-company', samples[1][1]);
  const server = createServer((req, res) => {
    partner.handle(req, res, new URL(req.url, 'http://127.0.0.1').pathname).catch(error => res.destroy(error));
  });
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${server.address().port}/api/v1/history`;
  async function signed(input, owner = key, validSignature = true) {
    const body = JSON.stringify(input), ts = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', owner.secret).update(`${ts}.POST./api/v1/history.${body}`).digest('hex');
    const response = await fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json',
      'x-api-key': owner.key, 'x-timestamp': ts, 'x-signature': validSignature ? signature : 'invalid' } });
    return { status: response.status, ...await response.json() };
  }
  async function expectRounds(input, expected, owner = key) {
    const result = await signed({ playerId: 'same-external-id', ...input }, owner);
    assert.equal(result.status, 200, JSON.stringify(input));
    assert.equal(result.count, expected.length, JSON.stringify(input));
    assert.deepEqual(result.rounds.map(round => round.requestId), expected, JSON.stringify(input));
    assert(result.rounds.every(round => round.round.phase === 'settled'));
  }
  await t.test('inclusive seconds and equivalent UTC offsets', async () => {
    await expectRounds({ from: '2026-11-03T01:00:00Z' }, ['next', 'last', 'after', 'boundary']);
    await expectRounds({ to: '2026-11-03T01:00:00Z' }, ['boundary', 'before']);
    for (const instant of ['2026-11-03T01:00:00Z', '2026-11-03T01:00:00.0Z', '2026-11-03T01:00:00.00Z',
      '2026-11-03T01:00:00.000Z', '2026-11-03T02:00:00+01:00', '2026-11-02T20:00:00-05:00', '2026-11-03T06:30:00+05:30']) {
      await expectRounds({ from: instant, to: instant }, ['boundary']);
    }
  });
  await t.test('sub-millisecond bounds never round across a stored instant', async () => {
    for (const fraction of ['0001', '000999999999999999', '0000000000000000001']) {
      const instant = `2026-11-03T01:00:00.${fraction}Z`;
      await expectRounds({ from: instant }, ['next', 'last', 'after']);
      await expectRounds({ to: instant }, ['boundary', 'before']);
      await expectRounds({ from: instant, to: instant }, []);
    }
    await expectRounds({ from: '2026-11-03T02:00:00.0001+01:00' }, ['next', 'last', 'after']);
    await expectRounds({ to: '2026-11-02T20:00:00.0001-05:00' }, ['boundary', 'before']);
    await expectRounds({ from: '2026-11-03T01:00:00.9999999Z' }, ['next']);
    await expectRounds({ to: '2026-11-03T01:00:00.9999999Z' }, ['last', 'after', 'boundary', 'before']);
    await expectRounds({ from: '2026-11-03T01:00:00.0000000Z', to: '2026-11-03T01:00:00.0000000Z' }, ['boundary']);
    await expectRounds({ from: '2026-11-03T01:00:00.0010000Z', to: '2026-11-03T01:00:00.0010000Z' }, ['after']);
    await expectRounds({ from: '2026-11-03T00:59:59.9999Z', to: '2026-11-03T01:00:00Z' }, ['boundary']);
    await expectRounds({ from: '9999-12-31T23:59:59.9999Z' }, []);
    await expectRounds({ from: '2026-11-03T01:00:00.1Z' }, ['next', 'last']);
    await expectRounds({ from: '2026-11-03T01:00:00.0001Z', to: '2026-11-03T01:00:00.0009Z' }, []);
  });
  await t.test('invalid dates and values are rejected explicitly', async () => {
    for (const value of ['', null, false, 0, [], {}, 'not-a-date', '2026-11-03', '2026-11-03T01:00:00',
      '2026-02-29T01:00:00Z', '2026-04-31T01:00:00Z', '2026-13-01T01:00:00Z', '2026-11-00T01:00:00Z',
      '2026-11-03T24:00:00Z', '2026-11-03T01:00:60Z', '2026-11-03T01:00:00+24:00', '2026-11-03T01:00:00+01:60',
      '2026-11-03T01:00:00Z ', '2026-11-03T01:00:00Z\n', '0000-01-01T00:00:00+01:00', '9999-12-31T23:59:59-01:00']) {
      for (const name of ['from', 'to']) {
        const result = await signed({ [name]: value });
        assert.equal(result.status, 400, `${name}: ${JSON.stringify(value)}`);
        assert.match(result.error, new RegExp(`${name} must be an ISO timestamp`));
      }
    }
    await expectRounds({ from: '2024-02-29T01:00:00Z', to: '2024-02-29T01:00:00Z' }, []);
  });
  await t.test('unfiltered history, player filters, key isolation and auth are unchanged', async () => {
    await expectRounds({}, ['next', 'last', 'after', 'boundary', 'before']);
    await expectRounds({ playerId: undefined }, ['other-player', 'next', 'last', 'after', 'boundary', 'before']);
    await expectRounds({ limit: 2 }, ['next', 'last']);
    await expectRounds({ playerId: 'other-player' }, ['other-player']);
    await expectRounds({}, ['other-company'], otherKey);
    await expectRounds({ from: '2026-11-03T01:00:00Z', to: '2026-11-03T01:00:00Z' }, ['other-company'], otherKey);
    assert.equal((await signed({ from: 'invalid' }, key, false)).status, 401);
    assert.equal((await signed({ from: 'invalid' }, noHistory)).status, 403);
    await partner.keys.revoke(otherKey.id);
    assert.equal((await signed({}, otherKey)).status, 401);
  });
});

const enabled=Boolean(process.env.CROUPIER_POSTGRES_QA_CONFIG);
test('real Neon persists atomic commands, auth epochs, account lifecycle and probe receipts under concurrency', {skip:!enabled},async()=>{
  const config=JSON.parse(await readFile(process.env.CROUPIER_POSTGRES_QA_CONFIG,'utf8')),store=createPostgresStore({connectionString:config.databaseUrl});
  const suffix=randomUUID().slice(0,8),username=`qa-${suffix}`,password='Synthetic-Only-Password-4173',actor='qa-operator';
  let player,profile,operatorId,partnerKey,partnerPlayer;
  try {
    assert.equal((await store.pool.query('SELECT current_database() AS name')).rows[0].name,'croupier_game_qa');
    const admin=createPlayerAdministration({db:store.db});player=await admin.create({username,password,actor,reason:'synthetic lifecycle/concurrency test'});
    const bets=[{main:5,pp:0,tp:0},...Array.from({length:6},()=>({main:0,pp:0,tp:0}))],command=createPostgresNativeTableCommand({pool:store.gamePool});
    const request={id:player.id,op:'start',version:0,requestId:'qa-same-command',bets};
    const receipts=await Promise.all([command(request),command(request),command(request)]);assert.deepEqual(receipts[0],receipts[1]);assert.deepEqual(receipts[1],receipts[2]);
    assert.equal((await store.db.prepare('SELECT balance FROM players WHERE id=?').get(player.id)).balance,995);
    assert.equal((await store.db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE player_id=? AND type='start'").get(player.id)).n,1);
    const before=await store.db.prepare('SELECT state FROM blackjack_tables WHERE player_id=?').get(player.id);
    await assert.rejects(store.db.transaction(async()=>{await store.db.prepare('UPDATE players SET balance=? WHERE id=?').run(1,player.id);await store.db.prepare('INSERT INTO transactions(player_id,type,amount,currency,at) VALUES(?,?,?,?,?)').run('missing-player','qa',1,'USD','qa');}),/foreign key/);
    assert.equal((await store.db.prepare('SELECT balance FROM players WHERE id=?').get(player.id)).balance,995);assert.deepEqual(await store.db.prepare('SELECT state FROM blackjack_tables WHERE player_id=?').get(player.id),before);
    await assert.rejects(admin.setStatus({playerId:player.id,status:'closed',actor,reason:'active-hand close must fail'}),/round/);
    const identity=craigIdentity(store.boDb),epoch=installBoAuthEpoch(store.boDb),salt=randomBytes(16).toString('hex'),hash=scryptSync(password,salt,64).toString('hex');
    operatorId=(await store.pool.query('INSERT INTO croupier_auth.users(username,salt,hash,role,created_at)VALUES($1,$2,$3,$4,$5)RETURNING id',[`qa-op-${suffix}`,salt,hash,'admin',new Date().toISOString()])).rows[0].id;
    const authenticated=await identity.authenticate(`qa-op-${suffix}`,password);assert.equal(authenticated.id,operatorId);assert.equal(await epoch(operatorId),0);
    await store.boDb.prepare('UPDATE users SET role=? WHERE id=?').run('reader',operatorId);assert.equal(await epoch(operatorId),1);
    await store.boDb.prepare('UPDATE users SET role=? WHERE id=?').run('admin',operatorId);assert.equal(await epoch(operatorId),2);
    const account=await identity.find(`qa-op-${suffix}`);
    const partner=installPartnerApi({db:store.db,boDb:store.boDb,shoeCommand,newGame,getPlayer:id=>store.db.prepare('SELECT * FROM players WHERE id=?').get(id),logTx:(id,type,amount,currency,meta)=>store.db.prepare('INSERT INTO transactions(player_id,type,amount,currency,meta,at)VALUES(?,?,?,?,?,?)').run(id,type,amount,currency,meta,new Date().toISOString()),jwtSign:()=> 'synthetic-launch',publicUrl:origins.publicUrl,publicGamePath:'/game',root:'.'});
    partnerKey=await partner.keys.create({name:`QA ${suffix}`},account.name);
    const signed=async(path,input,{timestamp=String(Math.floor(Date.now()/1000))}={})=>{const body=JSON.stringify(input),signature=createHmac('sha256',partnerKey.secret).update(`${timestamp}.POST.${path}.${body}`).digest('hex');const result=await invoke(partner.handle,origins.publicUrl+path,{body,method:'POST',headers:{'x-api-key':partnerKey.key,'x-timestamp':timestamp,'x-signature':signature}});return {...result,json:JSON.parse(result.body)};};
    assert.equal((await signed('/api/v1/ping',{}, {timestamp:'not-a-number'})).status,401);
    assert.equal((await signed('/api/v1/demo-credit',{playerId:'synthetic-partner',amount:100})).status,200);
    partnerPlayer=(await store.db.prepare('SELECT player_id FROM partner_players WHERE key_id=?').get(partnerKey.id)).player_id;
    const launch=await signed('/api/v1/launch',{playerId:'synthetic-partner'});assert.equal(launch.status,200);assert.match(launch.json.url,/\/game\?launch=[^&]+$/);
    const partnerCommand={playerId:'synthetic-partner',op:'start',requestId:`partner-${suffix}`,version:0,bets};
    const concurrent=await Promise.all([signed('/api/v1/table',partnerCommand),signed('/api/v1/table',partnerCommand)]);assert.equal(concurrent[0].status,200);assert.deepEqual(concurrent[0].json,concurrent[1].json);
    assert.equal((await store.db.prepare('SELECT balance FROM players WHERE id=?').get(partnerPlayer)).balance,95);
    const wrongPlayer=await signed('/api/v1/table',{...partnerCommand,playerId:'other-player'});assert.equal(wrongPlayer.status,400);assert.match(wrongPlayer.json.error,/another player/);
    assert.equal((await store.db.prepare('SELECT COUNT(*) AS n FROM partner_players WHERE key_id=?').get(partnerKey.id)).n,1,'failed reused request does not create another player');
    const history=await signed('/api/v1/history',{playerId:'synthetic-partner'});assert.equal(history.json.count,1);assert.equal(history.json.rounds[0].playerId,'synthetic-partner');assert.equal(history.json.rounds[0].requestId,partnerCommand.requestId);assert.equal(history.json.rounds[0].tableVersion,1);
    await store.boDb.prepare('UPDATE api_keys SET wallet_url=? WHERE id=?').run('https://wallet.example.invalid',partnerKey.id);
    assert.equal((await signed('/api/v1/balance',{playerId:'synthetic-partner'})).status,503,'external wallet never silently falls back to internal funds');
    const partnerAuthority=id=>store.boDb.prepare('SELECT id,revoked_at,wallet_url FROM api_keys WHERE id=?').get(id);
    const auth=playerAuth(store.db,()=>{throw Error('unexpected player creation');},identity,{playerAccounts:true,partnerAuthority});
    const req={headers:{},socket:{}},claims={sub:player.id,partner:partnerKey.id,displayName:'Synthetic'};
    assert.equal(await auth.partnerAllowed(partnerKey.id),false);
    await assert.rejects(auth.fromPartner(req,claims),/launch is unavailable/);
    await store.boDb.prepare('UPDATE api_keys SET wallet_url=NULL WHERE id=?').run(partnerKey.id);
    const cookie=await auth.fromPartner(req,claims);
    assert.equal((await auth.session({headers:{cookie},socket:{}})).playerId,player.id);
    const restarted=playerAuth(store.db,()=>{throw Error('unexpected');},identity,{playerAccounts:true,partnerAuthority});assert.equal(await restarted.user({headers:{cookie}}),player.id);
    await store.boDb.prepare('UPDATE api_keys SET revoked_at=? WHERE id=?').run('synthetic-revocation',partnerKey.id);
    assert.equal(await restarted.user({headers:{cookie}}),null,'revoked partner cookie cannot enter the native game');
    await assert.rejects(auth.fromPartner(req,claims),/launch is unavailable/);
    await store.boDb.prepare('UPDATE api_keys SET revoked_at=NULL,wallet_url=? WHERE id=?').run('https://wallet.example.invalid',partnerKey.id);
    assert.equal(await restarted.user({headers:{cookie}}),null,'external partner cookie cannot bypass the explicit wallet gate');
    const missingAuthority=playerAuth(store.db,()=>{throw Error('unexpected');},identity);
    assert.equal(await missingAuthority.user({headers:{cookie}}),null,'missing partner authority fails closed');
    await store.boDb.prepare('UPDATE api_keys SET wallet_url=NULL WHERE id=?').run(partnerKey.id);
    await admin.setStatus({playerId:player.id,status:'blocked',actor,reason:'synthetic block'});assert.equal(await restarted.user({headers:{cookie}}),null);
    await assert.rejects(command({id:player.id,op:'state'}),/unavailable/);await assert.rejects(auth.fromPartner(req,claims),/unavailable/);
    await admin.setStatus({playerId:player.id,status:'active',actor,reason:'synthetic reactivate'});
    assert.equal(await restarted.user({headers:{cookie}}),null);assert.equal((await store.db.prepare('SELECT balance FROM players WHERE id=?').get(player.id)).balance,995);
    const memory=await createPlayerChatMemory(store.db),scope={playerId:player.id,dealerId:'astrid'};profile=await memory.profile(scope);
    const pending=await memory.begin({...scope,requestId:'qa-chat-1',message:'Retain this synthetic history'});await pending.commit({kind:'generatedText',exactText:'Synthetic response'});
    assert.equal((await memory.profile(scope)).history.length,2);
    const forgetRace=await memory.begin({...scope,requestId:'qa-chat-2',message:'Must not resurrect after forget'});await memory.forget(scope);await assert.rejects(forgetRace.commit({kind:'generatedText',exactText:'Discard this answer'}),/forgotten|stale/);
    assert.equal((await memory.profile(scope)).history.length,0);
    const probe=await createPlayerProbeStore(store.db,memory,{random:()=>0}),policy={...createDefaultProbePolicy(),mode:'automatic',probability:1,inactivityMs:0,cooldownMs:0,maxPerHour:10};
    const owner='qa-owner',tab='qa-tab',flags={present:true,quiet:true,typing:false,enabled:true,sound:true};
    await probe.observe(scope,{owner,tab,flags,policy,revision:'qa-policy'});
    const reserved=await probe.reserve(scope,{requestId:'qa-probe-1',owner,tab,policy,revision:'qa-policy',quiet:true});assert.equal(reserved.reason,'reserved');
    await probe.generated(scope,reserved.ticket,{speak:true,text:'A synthetic initiative.',topicId:'qa-topic',memoryIds:[]});
    assert.equal(await probe.finish(scope,reserved.ticket,'playing'),true);assert.equal(await probe.finish(scope,reserved.ticket,'played'),true);
    assert.equal((await memory.profile(scope)).history.at(-1).text,'A synthetic initiative.');assert.equal((await probe.inspect(scope,policy)).latest.state,'played');
    assert.equal(await probe.finish(scope,reserved.ticket,'played'),false);
    // A failure in the durable receipt callback must roll back memory too.
    const latest=await memory.profile(scope);await assert.rejects(memory.playedInitiative({...scope,text:'Never retained',expectedRevision:latest.revision},async()=>{await new Promise(resolve=>setTimeout(resolve,1));throw Error('receipt failure');}),/receipt failure/);
    assert.deepEqual(await memory.profile(scope),latest);
    await store.db.prepare('UPDATE blackjack_tables SET state=? WHERE player_id=?').run(JSON.stringify({version:1,shoe:null,round:null,paid:false,last:null}),player.id);
    await admin.setStatus({playerId:player.id,status:'closed',actor,reason:'synthetic close'});
    await assert.rejects(admin.setStatus({playerId:player.id,status:'active',actor,reason:'must stay closed'}),/cannot/);
    assert.ok((await store.db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE player_id=?').get(player.id)).n>=2);
  }finally{
    if(partnerKey){for(const table of ['partner_rounds','partner_idem','partner_players'])await store.db.prepare(`DELETE FROM ${table} WHERE key_id=?`).run(partnerKey.id);await store.boDb.prepare('DELETE FROM api_keys WHERE id=?').run(partnerKey.id);}
    if(partnerPlayer){for(const table of ['transactions','blackjack_tables','native_presentations'])await store.db.prepare(`DELETE FROM ${table} WHERE player_id=?`).run(partnerPlayer);await store.db.prepare('DELETE FROM players WHERE id=?').run(partnerPlayer);}
    if(player){
      if(profile){const scope=`${profile.playerRef}:astrid`;for(const table of ['player_probe_attempts','player_probe_sessions','player_probe_sources','player_probe_facts','player_probe_rounds','player_probe_profiles'])await store.db.prepare(`DELETE FROM ${table} WHERE scope=?`).run(scope);for(const table of ['player_chat_memory_profiles','player_chat_memory_requests'])await store.db.prepare(`DELETE FROM ${table} WHERE player_ref=?`).run(profile.playerRef);}
      for(const table of ['player_accounts','player_sessions','craig_player_links','transactions','blackjack_tables','native_presentations','player_admin_events'])await store.db.prepare(`DELETE FROM ${table} WHERE player_id=?`).run(player.id);
      await store.db.prepare('DELETE FROM players WHERE id=?').run(player.id);
    }
    if(operatorId){await store.boDb.prepare('DELETE FROM lab_sessions WHERE craig_user_id=?').run(operatorId);await store.boDb.prepare('DELETE FROM users WHERE id=?').run(operatorId);await store.boDb.prepare('DELETE FROM bo_auth_epochs WHERE user_id=?').run(operatorId);}
    await store.close();
  }
});

test('external wallet keys fail closed on every documented money endpoint and Admin launch', async t => {
  const store = await createPgliteStore(); t.after(() => store.close());
  const { db, boDb } = store, origin = 'https://partner.example.invalid';
  const forbidden = () => assert.fail('Blocked wallet must not reach play, auth, or money writes');
  const partner = installPartnerApi({ db, boDb, shoeCommand: forbidden, newGame: forbidden,
    getPlayer: forbidden, logTx: forbidden, jwtSign: forbidden, publicUrl: origin, root: '.' });
  const key = await partner.keys.create({ name: 'Synthetic external wallet', scopes: ['launch', 'play', 'wallet'], walletUrl: 'https://wallet.example.invalid' }, null);
  for (const path of ['/api/v1/launch', '/api/v1/table', '/api/v1/demo-credit', '/api/v1/balance']) {
    const body = JSON.stringify({ playerId: 'synthetic-external', op: 'start', amount: 10, currency: 'EUR' });
    const ts = String(Math.floor(Date.now() / 1000));
    const response = await invoke(partner.handle, origin + path, { method: 'POST', body, headers: {
      'x-api-key': key.key, 'x-timestamp': ts, 'x-signature': createHmac('sha256', key.secret).update(`${ts}.POST.${path}.${body}`).digest('hex') } });
    assert.equal(response.status, 503, path);
    assert.match(JSON.parse(response.body).error, /External wallet is not enabled/);
  }
  await assert.rejects(partner.keys.mintLaunch(key.id, { playerId: 'synthetic-external' }), error => error.statusCode === 503);
  for (const table of ['players', 'partner_players', 'transactions'])
    assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).n, 0, `${table} remains untouched`);
});
