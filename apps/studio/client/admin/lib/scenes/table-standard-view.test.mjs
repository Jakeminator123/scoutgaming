import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as viewModule from './table-standard-view.mjs';
import {TABLE_STANDARD_RESET,tableStandardPath,tableStandardView} from './table-standard-view.mjs';
import {OLIVE_PLACEMENT,T2_PLACEMENT} from '../../../../test/fixtures/table-standard-manifests.mjs';

// Placera (Miljöer › Lager och placering) shows the film bank's Standardbord as one quiet row.
const base={filmBank:'kevin-paow-c7138759',filmBankLabel:'PAOW',table:{sha256:'4'.repeat(64),label:'Breda bordet, oliv (olive-blackjack-v1, 2048×768)',alternative:false}};
const ready={...base,status:'ready',tableId:'11111111-1111-4111-8111-111111111111',placement:structuredClone(OLIVE_PLACEMENT)};
// bord-3d-v2 in view: the bank's alternative, whose placement has a contact row (dealerSplit).
const alternative={...base,status:'ready',tableId:'22222222-2222-4222-8222-222222222222',placement:structuredClone(T2_PLACEMENT),
  table:{sha256:'c'.repeat(64),label:'bord-3d-v2 (valnöt och smaragd, 1920×1080)',alternative:true}};

test('the read is one path per dealer, environment and table graphic, without a query string',()=>{
  assert.equal(tableStandardPath('jakob-3'),'/api/forge/jakob-3/studio/table-standard');
  assert.equal(tableStandardPath('jakob-3',{compositionId:'jakob-3-standard',tableId:ready.tableId}),'/api/forge/jakob-3/studio/table-standard/jakob-3-standard/'+ready.tableId);
  assert.equal(tableStandardPath('jakob-3',{tableId:ready.tableId}),'/api/forge/jakob-3/studio/table-standard','a table graphic belongs to an environment');
});
test('the row says what is missing before it offers anything, and offers Återställ till standarden only when it changes the draft',()=>{
  assert.equal(tableStandardView(null),null);
  assert.deepEqual(tableStandardView({...base,status:'table-missing'}),{tone:'warn',text:'Standardbordet är inte uppladdat än.',detail:base.table.label,action:false,note:null});
  assert.equal(tableStandardView({...base,status:'placement-missing'}).text,'Standardbordet saknar uppmätt placering för den här filmbanken.');
  const offered=tableStandardView(ready,{reset:{changed:true,reason:null}});
  assert.equal(offered.text,'Standard från filmbanken PAOW (uppmätt 2026-11-05)');
  assert.equal(offered.detail,'Standardbord: '+base.table.label);assert.equal(offered.action,true);
  assert.equal(offered.note,null,'the olive placement has no contact row');
  const split=tableStandardView(alternative,{reset:{changed:true,reason:null},dealerSplit:T2_PLACEMENT.dealerSplit});
  assert.equal(split.detail,'Alternativ till Standardbordet: '+alternative.table.label);assert.equal(split.action,true);
  assert.equal(split.note,'Kontaktraden sparas först när spelmotorn läser v48.');
  const used=tableStandardView(alternative,{reset:{changed:false,reason:null},inUse:true,dealerSplit:T2_PLACEMENT.dealerSplit});
  assert.equal(used.action,false);assert.equal(used.tone,'ok');assert.match(used.detail,/miljön använder standarden$/);assert.equal(used.note,null);
  const other=tableStandardView(ready,{reset:{changed:false,reason:'other-table'}});
  assert.equal(other.action,false);assert.match(other.detail,/välj den som bordsgrafik/);
  const proposal=tableStandardView({...alternative,placement:{...alternative.placement,method:'förslag'}},{reset:{changed:true,reason:null}});
  assert.equal(proposal.text,'Standard från filmbanken PAOW (förslag 2026-11-05)');assert.match(proposal.detail,/^Alternativ till Standardbordet: /);
});

// The real row (table-standard-row.tsx), rendered on the server.
function render(props){
  const require=createRequire(import.meta.url),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
  const module={exports:{}},source=readFileSync(new URL('../../components/studio/table-standard-row.tsx',import.meta.url),'utf8');
  runInNewContext(transformSync(source,{loader:'tsx',format:'cjs',jsx:'automatic'}).code,{module,exports:module.exports,
    require:name=>name==='react'||name.startsWith('react/')?require(name):name==='../../lib/scenes/table-standard-view.mjs'?viewModule
      :name.endsWith('lib/lab-url.mjs')?{labUrl:value=>'/studio'+value}:assert.fail('Unexpected import '+name)});
  return renderToStaticMarkup(React.createElement(module.exports.TableStandardRow,props));
}
test('the row is a quiet status line with one secondary button, never the view\'s primary',()=>{
  const html=render({view:tableStandardView(ready,{reset:{changed:true,reason:null}}),disabled:false,onReset(){}});
  assert.match(html,/role="status"/);assert.match(html,/Standard från filmbanken PAOW \(uppmätt 2026-11-05\)/);
  assert.match(html,new RegExp('<button type="button" class="studio-button" data-action="table-standard-reset">'+TABLE_STANDARD_RESET+'</button>'));
  assert.doesNotMatch(html,/studio-save|sg-btn-primary/);
  assert.match(render({view:tableStandardView(ready,{reset:{changed:true,reason:null}}),disabled:true,onReset(){}}),/disabled=""/);
  const missing=render({view:tableStandardView({...base,status:'table-missing'}),disabled:false,onReset(){}});
  assert.match(missing,/Standardbordet är inte uppladdat än\./);assert.match(missing,/Breda bordet, oliv \(olive-blackjack-v1/);assert.doesNotMatch(missing,/<button/);
  assert.equal(render({view:null,disabled:false,onReset(){}}),'');
});
