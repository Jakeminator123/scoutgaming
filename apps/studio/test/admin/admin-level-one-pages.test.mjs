import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as clientNavigation from '../../client/admin/lib/admin-navigation.ts';
import * as dealerCoverage from '../../client/admin/lib/dealers/dealer-coverage.mjs';
import * as economyJournal from '../../client/admin/lib/economy-journal.mjs';
import {addDealer,createEmptyProject} from '../../../../packages/presentation/contracts/studio-model.mjs';

// Admin's level-1 pages on the one page template (docs/design/README.md, R6) with the real kit and hub, rendered
// on the server: Översikt, Konton and System. Native readers and the chart are stubbed with the props they get;
// no request leaves the test. What is read: the eyebrow, one <h1>, the tab row and the quiet note inside the
// header before the content, at most one primary (R1), no "kommer senare" (R3) and no "›" paths.
const studio=new URL('../../',import.meta.url),client=new URL('client/admin/',studio);
const require=createRequire(new URL('package.json',studio));
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
const h=React.createElement;
const compile=(url,resolve)=>{const module={exports:{}};runInNewContext(transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,
  {module,exports:module.exports,URL,URLSearchParams,AbortController,structuredClone,fetch:()=>new Promise(()=>{}),require:resolve});return module.exports;};

function pages({pathname='/admin',search=''}={}){
  const query=new URLSearchParams(search);
  const navigation={__esModule:true,default:({href,children,className,...rest})=>h('a',{href,className,'aria-current':rest['aria-current'],'aria-label':rest['aria-label']},children),
    usePathname:()=>pathname,useSearchParams:()=>query,navigate(){}};
  const ui={},uiRequire=name=>name.endsWith('runtime/navigation')?navigation:name.startsWith('./')?(ui[name]??=compile(new URL('components/ui/'+name.slice(2)+'.tsx',client),uiRequire)):require(name);
  const connected={Administration:props=>h('section',{'data-admin-group':props.group,'data-admin-section':props.section}),EconomyPanel:()=>h('section',{'data-economy':''}),AgentModelsPanel:()=>h('section',{'data-agent-models':''})};
  const resolve=extra=>name=>name==='react'||name.startsWith('react/')?require(name):name.endsWith('runtime/navigation')?navigation:name.startsWith('../ui/')?uiRequire('./'+name.slice(6))
    :name==='../../lib/admin-navigation'?clientNavigation:name==='./connected-services'?connected:Object.hasOwn(extra,name)?extra[name]:require(name);
  const page=file=>new URL('components/studio/'+file,client);
  return {
    accounts:compile(page('accounts-page.tsx'),resolve({})).AccountsPage,
    system:compile(page('system-page.tsx'),resolve({'./resource-connections':{ResourceConnections:()=>h('section',{'data-resources':''})}})).SystemPage,
    home:compile(page('admin-home.tsx'),resolve({
      recharts:new Proxy({},{get:()=>()=>null}),'../ui/chart':{ChartContainer:()=>null,ChartTooltip:()=>null,ChartTooltipContent:()=>null},
      '../../lib/connected-studio.mjs':{createStudioClient:()=>({load:()=>new Promise(()=>{})})},
      '../../lib/dealers/dealer-coverage.mjs':dealerCoverage,'../../lib/economy-journal.mjs':economyJournal,
      '../../lib/admin-session':{readAdminSession:()=>new Promise(()=>{})},
      '../../../../components/studio-administration':{createStudioAdminClient(){},studioAdminActor(){}},
      './dealer-identity-portrait':{DealerAvatar:props=>h('span',{'data-avatar':props.dealer.id})},
    })).AdminHome,
  };
}
const render=(type,props)=>renderToStaticMarkup(h(type,props));
const header=markup=>markup.slice(markup.indexOf('<header'),markup.indexOf('</header>')+'</header>'.length);
const primaries=markup=>[...markup.matchAll(/<(?:a|button)\b[^>]*class="([^"]*)"/g)].filter(match=>match[1].split(/\s+/).includes('bg-sg-lime'));
function template(markup,{eyebrow,title}){
  assert.equal([...markup.matchAll(/<h1\b/g)].length,1,'one page heading');
  assert.match(markup,new RegExp(`<h1\\b[^>]*>${title}</h1>`),'the heading holds the title only');
  const head=header(markup);
  assert.ok(head.indexOf('>'+eyebrow+'<')>=0&&head.indexOf('>'+eyebrow+'<')<head.indexOf('<h1'),'the eyebrow comes first');
  assert.ok(primaries(markup).length<=1,'at most one primary button per view (R1)');
  assert.doesNotMatch(markup.replace(/<[^>]+>/g,' '),/kommer (?:snart|senare)|i ett senare steg|›/,'no promises and no "›" paths');
  return head;
}
function tabbed(markup,{label,note,content}){
  const head=header(markup),after=markup.slice(markup.indexOf('</header>'));
  assert.ok(head.indexOf(`aria-label="${label}"`)>head.indexOf('</h1>'),'the tab row sits in the header, under the title');
  assert.ok(head.lastIndexOf(note)>head.indexOf(`aria-label="${label}"`)&&/<\/p><\/header>$/.test(head),'the quiet note is last, under the tab row');
  assert.ok(after.includes(content),'the open tab is content under the template');
  assert.equal(after.includes(`aria-label="${label}"`),false,'no second tab row in the content');
}

test('Konton: eyebrow, the tab row and a note per tab in the page template, no promise of a later step',()=>{
  const {accounts}=pages({pathname:'/admin/accounts',search:'flik=spelare'});
  const players=render(accounts,{active:true,tab:'spelare'});
  template(players,{eyebrow:'Konton',title:'Konton'});
  tabbed(players,{label:'Flikar',note:'Alla spelare oavsett bolag',content:'data-admin-section="players"'});
  assert.equal(primaries(players).length,0,'Konton has no create action of its own');
  const staff=render(accounts,{active:true,tab:'personal'});
  tabbed(staff,{label:'Flikar',note:'Scoutgamings egna konton',content:'data-admin-section="users"'});
  assert.match(header(staff),/<a href="\/admin\/companies"[^>]*>Bolag och spelbord<\/a>, på bolagets flik Team/,'the note links where members are invited, in words');
});

test('System: a secondary Intern lobby, the tab row in the template and no tool page inside a tab',()=>{
  const {system}=pages({pathname:'/admin/system',search:'flik=drift'});
  for(const [tab,content,note] of [['drift','data-admin-group="operations"','Spelstatus'],['agenter','data-agent-models','OpenAI-nyckelns läge'],['integration','data-admin-group="partners"','API-nycklar och testsession']]){
    const markup=render(system,{active:true,tab});
    const head=template(markup,{eyebrow:'Scoutgaming',title:'System'});
    tabbed(markup,{label:'Flikar',note,content});
    assert.match(head,/<a class="[^"]*border-sg-border[^"]*" href="\/admin\/lobby"[^>]*>Intern lobby<\/a>/,'Intern lobby is a secondary link in the actions');
    assert.equal(primaries(markup).length,0,tab);
  }
  const integration=header(render(system,{active:true,tab:'integration'}));
  assert.match(integration,/<a href="\/admin\/companies"[^>]*>Bolag och spelbord<\/a>, på bolagets flik Team/);
  assert.match(render(system,{active:true,tab:'agenter'}),/<h2\b[^>]*>OpenAI<\/h2>/,'the OpenAI card is a section under the page heading');
});

test('Översikt: one primary, company cards on the card template and whole table and dealer names',()=>{
  const {home}=pages();
  const long='Kvällsbordet vid fönstret med ett mycket långt namn som ska synas helt';
  let project=addDealer(createEmptyProject(),'elin','Elin · provdealer med ett långt namn som inte klipps');
  const workspace={project,inventory:{videos:[]},catalog:{source:'registered',administration:{
    operators:[{id:'north',name:'Nordbolaget',slug:'north',status:'active',archivedAt:null,packageRevision:3},{id:'south',name:'Sydbolaget',slug:'south',status:'active',archivedAt:null,packageRevision:null}],
    rooms:[{id:'room-a',name:long,operatorId:'north',state:'live',published:true,dealers:[{id:'elin',name:'Elin'}]}],dealers:[{id:'elin',name:'Elin'}]}}};
  const markup=render(home,{workspace});
  template(markup,{eyebrow:'Scoutgaming Admin',title:'Översikt'});
  const [primary,...others]=primaries(markup);
  assert.equal(others.length,0,'one primary');
  assert.match(markup.slice(primary.index).replace(/<[^>]+>/g,''),/^Nytt spelbord/,'Nytt spelbord is the primary');
  assert.doesNotMatch(markup,/class="[^"]*\btruncate\b/,'no name is cut');
  assert.ok(markup.includes(long),'the table name is shown whole');
  const cards=[...markup.matchAll(/<article\b[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/article>/g)];
  assert.equal(cards.length,2,'one inset card per active company');
  for(const [,classes,body] of cards){
    assert.ok(classes.includes('rounded-[10px]')&&classes.includes('bg-sg-surface-2'),'the kit card, inset');
    assert.match(body,/^<div[^>]*><h3\b/,'the company name is the card heading');
  }
  assert.match(cards[1][2],/Inga spelbord\. Ett spelbord skapas under bolaget, fliken Spelbord\./,'an empty company says what makes a table come');
});
