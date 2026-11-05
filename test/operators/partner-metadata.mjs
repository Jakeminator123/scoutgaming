import test from 'node:test';
import assert from 'node:assert/strict';
import {presentationEvents} from '../../services/game/presentation/partner-presentation.mjs';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import {installPartnerApi as asyncApi} from '../../services/game/storage/async-partner-api.mjs';
import {createPartnerDb} from '../fixtures/partner-db.mjs';

async function fixture(scopes=['lobby']) {
  const db=createPartnerDb();
  const reads=[];
  const unavailable=kind=>async path=>{reads.push({kind,path});throw Error('media must not be read');};
  const api=asyncApi({db,boDb:db,root:'missing-local-tree',publicUrl:'https://game.invalid',
    readMetadata:unavailable('metadata'),hasPublicMedia:unavailable('media')});
  const key=await api.keys.create({name:'catalog',scopes});
  async function invoke({path='/api/v1/assets',body='{}',signedBody=body,signedPath=path,headers={}}={}) {
    const ts=String(Math.floor(Date.now()/1000)),req=Readable.from([body]);
    req.method='POST';
    req.headers={'x-api-key':key.key,'x-timestamp':ts,
      'x-signature':createHmac('sha256',key.secret).update(`${ts}.POST.${signedPath}.${signedBody}`).digest('hex'),...headers};
    const res={writeHead(status,responseHeaders){this.status=status;this.headers=responseHeaders;},end(value){this.body=JSON.parse(value);}};
    await api.handle(req,res,path);return res;
  }
  return {invoke,reads};
}

test('signed legacy assets return 410 for every dealer without reading metadata or media',async()=>{
  const f=await fixture();
  for(const input of [{},{dealer:'astrid'},{dealer:'unknown'}]){
    const response=await f.invoke({body:JSON.stringify(input)});
    assert.equal(response.status,410);
    assert.deepEqual(response.body,{error:'legacy_assets_retired'});
    assert.equal(response.headers['Cache-Control'],'no-store');
  }
  assert.deepEqual(f.reads,[]);
});

test('retired assets still require authentication and the exact signed path and body',async()=>{
  const f=await fixture();
  for(const request of [
    {headers:{'x-api-key':undefined}},
    {headers:{'x-signature':'0'.repeat(64)}},
    {signedPath:'/api/v1/ping'},
    {body:'{"dealer":"astrid"}',signedBody:'{}'},
  ])assert.equal((await f.invoke(request)).status,401);
  assert.deepEqual(f.reads,[]);
});

test('retired assets retain the lobby scope boundary',async()=>{
  const f=await fixture(['events']);
  const response=await f.invoke();
  assert.equal(response.status,403);
  assert.deepEqual(response.body,{error:'scope lobby required',status:403});
  assert.deepEqual(f.reads,[]);
});

test('the existing lobby retirement is unchanged',async()=>{
  const f=await fixture();
  const response=await f.invoke({path:'/api/v1/lobby'});
  assert.equal(response.status,410);
  assert.deepEqual(response.body,{error:'legacy_lobby_retired',url:'/lobby'});
  assert.deepEqual(f.reads,[]);
});

test('deal cues preserve server order, destinations and hidden cards without choosing dealer footage',()=>{
  const round={phase:'decisions',active:0,holeDraw:5,legalActions:['hit','stand'],
    hands:[0,3,6].map((box,i)=>({box,cards:[{r:'2',s:'H',shoeDraw:i+1}]})),
    dealer:[{r:'K',s:'S',shoeDraw:4}]};
  const events=presentationEvents(null,{round},'start');
  assert.equal(events[0].line,'goodluck');
  assert.equal(events.at(-1).type,'turn');
  const deals=events.filter(event=>event.type==='deal');
  assert.deepEqual(deals.map(event=>event.shoeDraw),[1,2,3,4,5]);
  assert.deepEqual(deals.map(event=>event.box),[0,3,6,null,null]);
  assert.deepEqual(deals.map(event=>event.clip),['deal-left','deal-centre','deal-right','deal-dealer','deal-dealer'].map(action=>({action,fallback:'slide'})));
  assert.deepEqual(deals.slice(0,4).map(event=>event.card),[{r:'2',s:'H'},{r:'2',s:'H'},{r:'2',s:'H'},{r:'K',s:'S'}]);
  assert.equal(deals[4].faceDown,true);
  assert.equal(deals[4].card,null);
});
