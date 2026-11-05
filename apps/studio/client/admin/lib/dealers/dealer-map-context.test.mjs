import test from 'node:test';
import assert from 'node:assert/strict';
import {clearDealerMapContexts,dealerMapContext,readDealerMapContext,writeDealerMapContext} from './dealer-map-context.mjs';

// Jakob 2026-11-05: Dealers › Mannen i blått › Klipp showed Kevin V3's environment and table. A dealer's clip map opens
// where that dealer is used, never on an environment that does not allow it, and a choice is kept per dealer.
const lane=(id,allowed,dealer=null)=>({id,label:id,layers:{dealer:{allowed,default:dealer}}});
const room=(id,operatorId,compositionId,patch={})=>({id,name:id,operatorId,compositionId,game:'blackjack',state:'live',published:true,dealerIds:['mannen'],...patch});
const catalog=rooms=>({administration:{operators:[{id:'old',packageRevision:3},{id:'new',packageRevision:9}],rooms,dealers:[]}});
const project={lanes:[lane('kevin-palma',['kevin']),lane('blue',['mannen']),lane('blue-2',['mannen'],'mannen')],dealers:[]};

test('a dealer opens on the table it is used at, the newest published first, never in an environment that does not allow it',()=>{
  assert.deepEqual(dealerMapContext(catalog([room('kevin-table','new','kevin-palma',{dealerIds:['kevin','mannen']}),room('blue-old','old','blue'),room('blue-new','new','blue')]),project,'mannen'),
    {operatorId:'new',roomId:'blue-new',compositionId:'',game:'blackjack'});
  assert.deepEqual(dealerMapContext(catalog([room('paused','new','blue',{state:'preview'}),room('open','old','blue-2')]),project,'mannen').roomId,'open','an open, published table before a paused one');
  assert.equal(dealerMapContext(catalog([room('r','new','blue',{game:'roulette'})]),project,'mannen').game,'roulette');
});

test('without a table the dealer opens in the environment that allows it; without one, in none (Ingen miljö än)',()=>{
  assert.deepEqual(dealerMapContext(catalog([room('kevin-table','new','kevin-palma',{dealerIds:['kevin','mannen']})]),project,'mannen'),
    {operatorId:'',roomId:'',compositionId:'blue-2',game:'blackjack'},'its own default environment, not the table in Kevin’s');
  assert.deepEqual(dealerMapContext(catalog([]),project,'nobody'),{operatorId:'',roomId:'',compositionId:'',game:'blackjack'});
});

test('a chosen context is kept per dealer',()=>{
  clearDealerMapContexts(null);
  const store=new Map(),storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  writeDealerMapContext('mannen',{operatorId:'old',roomId:'blue-old',compositionId:'',game:'blackjack',chosen:true},storage);
  assert.equal(readDealerMapContext('kevin',storage),null,'another dealer has none');
  assert.equal(readDealerMapContext('mannen',storage).roomId,'blue-old');
  clearDealerMapContexts(null);
  assert.equal(readDealerMapContext('mannen',storage).roomId,'blue-old','read back from the session store');
  writeDealerMapContext('mannen',{operatorId:'old'},storage);
  assert.equal(readDealerMapContext('mannen',storage).roomId,'blue-old','an invalid value is never stored');
});
