import test from 'node:test';
import assert from 'node:assert/strict';
import {adminHref,adminPathname,enableAdminDocuments,hasAdminContext,isInternalAdminPathname,isStudioAdminRoute,leavesAdminNextPage,withAdminContext,parseAdminPath} from './admin-routing.mjs';

test('the eight menu pages and the three navs parse from the path; anything else is unknown',()=>{
  assert.deepEqual(parseAdminPath('/admin'),{page:'home',id:''});
  assert.deepEqual(parseAdminPath('/admin-app/admin/'),{page:'home',id:''});
  for(const [path,page] of [['/admin/dealers','dealers'],['/admin/scenes','scenes'],['/admin/material','material'],['/admin/companies','companies'],['/admin/accounts','accounts'],['/admin/system','system'],['/admin/guide','guide'],['/admin/demo','demo'],['/admin/lobby','lobby']])assert.deepEqual(parseAdminPath(path),{page,id:''},path);
  assert.deepEqual(parseAdminPath('/admin/dealers/dragan'),{page:'dealer',id:'dragan'});
  assert.deepEqual(parseAdminPath('/admin/companies/johns-bet'),{page:'company',id:'johns-bet'});
  assert.deepEqual(parseAdminPath('/admin-app/admin/rooms/room-1'),{page:'room',id:'room-1'});
  for(const path of ['/admin/rooms','/admin/clips','/admin/dealers/a/b','/admin/system/x','/admin/material/x','/admin/accounts/x','/admin/demo/x','/control/clips','/partner'])assert.equal(parseAdminPath(path).page,'unknown',path);
});

test('a dealer page in Next is the same route for the clip map, and a new path there is a new document',()=>{
  assert.deepEqual(parseAdminPath('/admin/dealers/dragan'),{page:'dealer',id:'dragan'});
  assert.deepEqual(parseAdminPath('/admin-app/admin/dealers/dragan'),{page:'dealer',id:'dragan'});
  assert.equal(isStudioAdminRoute('/admin/dealers/dragan'),true);
  assert.equal(parseAdminPath('/admin/dealers/dragan/rost').page,'unknown');
  assert.equal(new URL(withAdminContext('/admin/dealers/dragan?panel=intake','?table=room-one','/admin/dealers/dragan'),'https://a.invalid').searchParams.get('table'),'room-one');
  assert.equal(leavesAdminNextPage('/admin/dealers/dragan','/admin/scenes'),false,'old Admin keeps its own page changes until the tool surface says otherwise');
  // Nya Admins verktygsyta slår på att varje sida är ett eget dokument.
  enableAdminDocuments();
  try{
    assert.equal(leavesAdminNextPage('/admin/dealers/dragan','/admin/dealers/dragan'),false);
    assert.equal(leavesAdminNextPage('/admin-app/admin/dealers/dragan','/admin/dealers/dragan'),false);
    assert.equal(leavesAdminNextPage('/admin/dealers/dragan','/admin/dealers/dragan/rost'),true);
    assert.equal(leavesAdminNextPage('/admin/dealers/dragan','/admin/scenes'),true);
    assert.equal(leavesAdminNextPage('/admin/lobby','/admin/scenes'),false,'the internal lobby is not one of Admin\'s pages');
  }finally{enableAdminDocuments(false);}
});

test('the clip map is a Studio route only under the dealer nav; Miljöer has its own editor',()=>{
  for(const search of ['','?view=registered','?dealer=anna','?operator=north&table=north-roulette','?composition=scene','?lane=legacy']){
    assert.equal(isStudioAdminRoute('/admin',search),false);
    assert.equal(isStudioAdminRoute('/admin/dealers',search),false,'the dealer list never mounts the map');
    assert.equal(isStudioAdminRoute('/admin/companies',search),false);
  }
  for(const search of ['?dealer=anna','?operator=north&table=north-roulette'])assert.equal(hasAdminContext(search),true);
  assert.equal(isStudioAdminRoute('/admin/dealers/dragan','?flik=klipp'),true);
  assert.equal(isStudioAdminRoute('/admin/dealers/dragan','?flik=tal'),true);
  assert.equal(isStudioAdminRoute('/admin/scenes','?composition=scene'),false,'Miljöer never mounts the clip map');
  assert.equal(isStudioAdminRoute('/admin/material','?filter=bakgrund'),false,'Material never mounts the clip map');
  assert.equal(isStudioAdminRoute('/admin/rooms/room-1',''),false,'the room editor is not the clip map');
  assert.equal(isStudioAdminRoute('/admin/clips',''),false,'the retired address redirects instead');
});

test('only the clip map inherits room and template context; the dealer sits in the path',()=>{
  const context='?operator=north&table=room-one&dealer=anna&game=blackjack';
  assert.equal(withAdminContext('/admin',context),'/admin');
  assert.equal(withAdminContext('/admin/dealers',context),'/admin/dealers');
  assert.equal(withAdminContext('/admin/companies/north?flik=team',context),'/admin/companies/north?flik=team');
  assert.equal(withAdminContext('/admin/rooms/room-one?flik=spel',context),'/admin/rooms/room-one?flik=spel');
  assert.equal(withAdminContext('/admin/system?flik=drift',context),'/admin/system?flik=drift');
  assert.equal(withAdminContext('/admin/dealers/bea?flik=klipp#cards',context),'/admin/dealers/bea?flik=klipp&operator=north&table=room-one&game=blackjack#cards');
  assert.equal(withAdminContext('/admin/scenes',context),'/admin/scenes','the environment list never inherits a room or template');
  assert.equal(withAdminContext('/admin/material?filter=bakgrund',context),'/admin/material?filter=bakgrund','Material never inherits a room or template');
  assert.equal(new URLSearchParams(withAdminContext('/admin/dealers/bea?flik=klipp',context).split('?')[1]).has('dealer'),false,'a query dealer is never inherited');
  assert.equal(withAdminContext('https://outside.invalid/admin/dealers/bea',context),'https://outside.invalid/admin/dealers/bea');
});

// Jakob 2026-11-05: Mannen i blått opened with Kevin V3's environment and table. With the current page known, the
// context follows only the same dealer's tabs; another dealer, or a page that is not a dealer, passes none.
test('the clip map context stays with its dealer: another dealer gets none',()=>{
  const context='?operator=north&table=room-one&composition=scene-a&game=blackjack';
  assert.equal(withAdminContext('/admin/dealers/bea?flik=tal',context,'/admin/dealers/bea'),'/admin/dealers/bea?flik=tal&operator=north&table=room-one&composition=scene-a&game=blackjack','the same dealer keeps its context between tabs');
  assert.equal(withAdminContext('/admin/dealers/mannen?flik=klipp',context,'/admin/dealers/kevin'),'/admin/dealers/mannen?flik=klipp','another dealer opens on its own context');
  assert.equal(withAdminContext('/admin/dealers/bea?flik=klipp',context,'/admin/dealers'),'/admin/dealers/bea?flik=klipp','the dealer list passes no context');
  assert.equal(withAdminContext('/admin/dealers/bea?flik=klipp&table=room-two',context,'/admin/dealers/kevin'),'/admin/dealers/bea?flik=klipp&table=room-two','an explicit context in the link is kept');
});

test('explicit scene links win while a new room does not inherit the old template',()=>{
  const context='?operator=a&table=room-a&composition=scene-a&dealer=astrid&game=blackjack';
  const target=href=>new URL(withAdminContext(href,context),'https://admin.fixture.invalid').searchParams;
  const otherRoom=target('/admin/dealers/nora?flik=klipp&operator=b&table=room-b&game=roulette');
  assert.equal(otherRoom.has('composition'),false);assert.equal(otherRoom.has('lane'),false);
  assert.equal(otherRoom.get('game'),'roulette');
  for(const href of ['/admin/dealers/nora?flik=klipp&operator=b&table=room-b','/admin/dealers/nora?flik=klipp&table=room-b','/admin/dealers/nora?flik=klipp&operator=b']){
    const inherited=target(href);
    assert.equal(inherited.has('game'),false,'an omitted game belongs to the new room');
    assert.equal(inherited.has('composition'),false);
  }
  // An environment link names its environment and nothing else from the clip map's context.
  const explicit=target('/admin/scenes?composition=scene-b');
  assert.equal(explicit.get('composition'),'scene-b');assert.equal(explicit.has('table'),false);assert.equal(explicit.has('operator'),false);
  assert.equal(target('/admin/dealers/nora?flik=klipp').get('composition'),'scene-a');
  assert.equal(target('/admin/dealers/nora?flik=klipp').get('game'),'blackjack');
});

test('admin home is an internal navigation target even when Studio is busy',()=>{
  assert.equal(isInternalAdminPathname('/admin'),true);
  assert.equal(isInternalAdminPathname('/admin/rooms/room-1'),true);
  assert.equal(isInternalAdminPathname('/admin/lobby'),false);
  assert.equal(isInternalAdminPathname('/control'),false);
});

test('old design links translate root queries and fragments without changing external or similar paths',()=>{
  for(const suffix of ['', '?dealer=astrid', '#clips']){
    assert.equal(adminHref('/control'+suffix),'/admin'+suffix);
  }
  assert.equal(adminHref('/control/clips?dealer=astrid#speech'),'/admin/dealers/astrid?flik=klipp#speech');
  for(const href of ['/admin/dealers/astrid?flik=klipp','/controller','https://outside.invalid/control','//outside.invalid/control']){
    assert.equal(adminHref(href),href);
  }
});

test('direct Studio mount resolves to Admin without inventing a Control pathname',()=>{
  for(const path of ['/admin','/admin/dealers/dragan','/admin/system']){
    assert.equal(adminPathname(path),path);
    assert.equal(adminPathname('/admin-app'+path),path);
  }
  for(const path of ['/control/clips','/admin-app/control/clips','/admin-app/administrator']){
    assert.equal(adminPathname(path),path);
  }
});

test('the retired company register opens the company nav with the same company and fragment',()=>{
  for(const prefix of ['','/admin-app'])assert.equal(adminHref(prefix+'/admin/admin/operators?operator=b#team'),'/admin/companies/b#team');
  assert.equal(adminHref('/admin/admin/operators'),'/admin/companies');
  for(const href of ['/admin/admin/operators-extra','/admin/admin/operators/details'])assert.equal(adminHref(href),href);
});

test('saved player-account aliases open Konton › Spelarkonton with exact query and fragment',()=>{
  const suffix='?operator=north&table=room-one&composition=scene&dealer=anna&game=roulette&tag=a&tag=b#history';
  for(const path of ['/admin/admin/players','/admin-app/admin/admin/players','/control/players','/admin-app/control/players']){
    assert.equal(adminHref(path+suffix),'/admin/accounts?flik=spelare'+suffix.replace('?','&'));
  }
  // System's old account tabs land on Konton in one step; its remaining tabs stay.
  assert.equal(adminHref('/admin/system?flik=spelare&dealer=anna'),'/admin/accounts?flik=spelare&dealer=anna');
  assert.equal(adminHref('/admin/system?flik=personal'),'/admin/accounts?flik=personal');
  assert.equal(adminHref('/admin/system?flik=drift'),'/admin/system?flik=drift');
  for(const href of ['/admin/admin/players-extra','/admin/admin/players/details','https://outside.invalid/admin/admin/players','//outside.invalid/admin/admin/players','/control/login?returnTo=%2Fadmin%2Fadmin%2Fplayers'])assert.equal(adminHref(href),href);
});
