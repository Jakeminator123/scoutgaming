import test from 'node:test';
import assert from 'node:assert/strict';
import * as navigation from '../../../../packages/navigation/admin-navigation.mjs';
import {createEmptyProject,addDealer} from '../../../../packages/presentation/contracts/studio-model.mjs';
import * as coverage from '../../client/admin/lib/dealers/dealer-coverage.mjs';

// Admins meny och flikar som delad modul (packages/navigation/admin-navigation.mjs) och menyns räknare ur katalogen
// (dealer-coverage.mjs). Gamla Admins Hjälp-sida och sidomeny är borta; här prövas bara det delade.
test('company bookmarks keep working: old tab names land on the current company, System, account and dealer tabs',()=>{
  assert.equal(navigation.adminTabId('company',null),'spelbord');
  assert.equal(navigation.adminTabId('company','okand'),'spelbord');
  assert.equal(navigation.adminTabId('company','constructor'),'spelbord','an inherited key is no alias');
  for(const [old,tab] of [['utseende','spelbord'],['spelare','spelbord'],['integration','spelbord'],['journal','installningar'],['tilldelning','versioner'],['team','team'],['versioner','versioner']])
    assert.equal(navigation.adminTabId('company',old),tab,old);
  // Aliases are per page: System keeps Integration; its old account tabs are redirected to Konton, so here they fall back.
  assert.equal(navigation.adminTabId('system','integration'),'integration');assert.equal(navigation.adminTabId('system','spelare'),'drift');
  assert.equal(navigation.adminTabId('accounts','personal'),'personal');assert.equal(navigation.adminTabId('accounts',null),'spelare');
  // The dealer nav: Studio and Landningar became Miljö.
  for(const [old,tab] of [['studio','miljo'],['landningar','miljo'],['klipp','klipp'],['tal','tal'],['okand','klipp']])assert.equal(navigation.adminTabId('dealer',old),tab,old);
  assert.equal(navigation.adminTabId('system','lobby'),'drift','an old lobby bookmark lands on Drift');
});

test('every menu group has links, every link is a distinct Admin address and the start page comes first',()=>{
  for(const group of navigation.adminNavigationGroups)assert.ok(group.links.length>0,group.id);
  const hrefs=navigation.adminMenuLinks.map(link=>link.href);
  assert.equal(new Set(hrefs).size,hrefs.length,'no address appears twice');
  assert.ok(hrefs.every(href=>href.startsWith('/admin')),'every link stays in Admin');
  assert.equal(hrefs[0],'/admin','the start page is the first link');
  assert.equal(navigation.environmentHref('a b',{dealer:'d'}),'/admin/scenes?composition=a+b&dealer=d');
  assert.equal(navigation.environmentHref(),'/admin/scenes');
  assert.equal(navigation.materialHref('okänt'),'/admin/material?filter=bakgrund');
  assert.equal(navigation.materialHref('bordsgrafik',{game:'roulette'}),'/admin/material?filter=bordsgrafik&game=roulette');
});

const room=(id,extra={})=>({id,name:id,operatorId:'north',game:'blackjack',compositionId:'c',laneId:'g',state:'live',published:true,playable:true,dealerIds:[],dealers:[],dealerSource:'published',playUrl:null,...extra});
// The shape createStudioClient().load() returns: two dealers without clips, one playable, two unplayable and one archived spelbord.
const workspace=()=>({inventory:{videos:[]},project:addDealer(addDealer(createEmptyProject(),'dragan','Dragan'),'elin','Elin'),
  catalog:{source:'registered',administration:{revisions:{project:'p',administration:'a'},dealers:[],compositions:[],
    operators:[{id:'north',name:'North',slug:'north',status:'active',archivedAt:null,packageRevision:1}],
    rooms:[room('open'),room('paused',{state:'pending',playable:false}),room('draft',{published:false,playable:false}),room('gone',{state:'archived',playable:false})]}}});

test('the menu counts dealers missing clips and spelbord that cannot be played, from the catalog',()=>{
  assert.deepEqual(coverage.adminMenuCounts(workspace()),{'/admin/dealers':2,'/admin/companies':2});
  assert.deepEqual(coverage.adminMenuCounts(null),{});
});
