import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';

// The Admin kit rendered on the server: each part keeps its role, label and state
// for assistive technology.
// Keyboard and focus in a real browser: admin-kit-browser.test.mjs.
const client=new URL('../../client/',import.meta.url),ui=new URL('admin/components/ui/',client);
const require=createRequire(new URL('package.json',client));
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{buildSync}=require('esbuild');
const kit=(()=>{
  const {outputFiles:[bundle]}=buildSync({stdin:{contents:['kit','tabs','table','form','dropdown-menu','dialog','page-header','data-table'].map(name=>`export * from './${name}';`).join('\n'),resolveDir:fileURLToPath(ui),loader:'ts'},
    bundle:true,write:false,format:'cjs',platform:'node',jsx:'automatic',external:['react','react-dom','react/*','react-dom/*'],logLevel:'silent'});
  const module={exports:{}};
  runInNewContext(bundle.text,{module,exports:module.exports,require,console,setTimeout,clearTimeout});
  return module.exports;
})();
const html=(type,props={},...children)=>renderToStaticMarkup(React.createElement(type,props,...children));
const h=React.createElement;
const attribute=(markup,name)=>markup.match(new RegExp(`${name}="([^"]*)"`))?.[1];

test('Button renders a typed button, and asChild preserves the link destination',()=>{
  const button=html(kit.Button,{variant:'ghost',size:'sm'},'Återställ');
  assert.match(button,/<button\b[^>]*type="button"[^>]*>Återställ<\/button>/);
  const link=html(kit.Button,{asChild:true,variant:'primary'},h('a',{href:'/admin/companies'},'Bolag'));
  assert.match(link,/<a\b[^>]*href="\/admin\/companies"[^>]*>Bolag<\/a>/);
  assert.doesNotMatch(link,/<button\b/,'a navigation link must not be nested in a button');
});

test('Badge hides decorative dots from assistive technology while keeping the status text',()=>{
  for(const [tone,label] of [['live','öppet'],['off','Inte anslutet']]){
    const badge=html(kit.Badge,{tone,dot:true},label);
    assert.match(badge,/<span\b[^>]*aria-hidden="true"[^>]*><\/span>/);
    assert.ok(badge.includes(label));
  }
});

test('Card, PageHeader and EmptyState expose their headings, content and actions',()=>{
  const card=html(kit.Card,{title:'Arkiverade bolag',aside:'1 bolag'},'Innehåll');
  assert.match(card,/<h2\b[^>]*>Arkiverade bolag<\/h2>/);
  for(const text of ['1 bolag','Innehåll'])assert.ok(card.includes(text));
  const head=html(kit.PageHeader,{eyebrow:'Bolag',title:'Bolag och spelbord',intro:'Ingress',actions:h('button',null,'Nytt bolag'),tabs:h('nav',null,'flikar'),note:'Rad'});
  assert.match(head,/<h1\b[^>]*>Bolag och spelbord<\/h1>/);
  for(const text of ['Bolag','Ingress','Nytt bolag','flikar','Rad'])assert.ok(head.includes(text));
  const empty=html(kit.EmptyState,{title:'Inga arkiverade spelbord',text:'En mening.',action:h('a',{href:'/x'},'Till alla spelbord')});
  assert.match(empty,/role="status"/);
  assert.match(empty,/<a\b[^>]*href="\/x"[^>]*>Till alla spelbord<\/a>/);
});

// The page template (docs/design/README.md, R6): eyebrow → title with its status beside it (never inside the
// <h1>) → intro → actions to the right → the tab row → the quiet note last.
test('PageHeader keeps the template order and puts the status chip beside the heading, not in it',()=>{
  const head=html(kit.PageHeader,{eyebrow:'Innehåll',title:'Studion',chip:h(kit.Badge,{tone:'warn',dot:true},'Osparat'),intro:'Ingress',
    actions:h(kit.Button,{variant:'primary'},'Spara'),tabs:h('nav',{'aria-label':'Flikar'},'flikar'),note:'Tyst rad'});
  assert.match(head,/<h1\b[^>]*>Studion<\/h1>/,'the heading holds the title only');
  assert.doesNotMatch(head.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/)[0],/Osparat|<span/,'no chip inside the heading');
  const at=text=>head.indexOf(text);
  for(const [before,after] of [['Innehåll','<h1'],['</h1>','Osparat'],['Osparat','Ingress'],['Ingress','data-page-actions'],['data-page-actions','aria-label="Flikar"'],['aria-label="Flikar"','Tyst rad']])
    assert.ok(at(before)>=0&&at(before)<at(after),`${before} comes before ${after}`);
  assert.match(head,/^<header\b[\s\S]*Tyst rad<\/p><\/header>$/,'the tab row and the note belong to the header, the note last');
  assert.match(head.slice(at('Innehåll')-200,at('Innehåll')),/font-mono[^"]*uppercase/,'the eyebrow is mono capitals');
  // Without an eyebrow, chip, actions, tabs or note no empty slot is left behind.
  const bare=html(kit.PageHeader,{title:'Konton'});
  assert.doesNotMatch(bare,/data-page-status|data-page-actions|<nav|<p\b/);
});

test('Kit controls are 40 px; small sizes grow to 40 px on touch and status chips never shrink',()=>{
  const classes=markup=>markup.match(/class="([^"]*)"/)[1].split(/\s+/);
  for(const [props,expected] of [[{},'h-10'],[{size:'md'},'h-10'],[{size:'icon','aria-label':'Uppdatera'},'size-10'],[{size:'lg'},'h-11']])
    assert.ok(classes(html(kit.Button,props,'x')).includes(expected),JSON.stringify(props));
  assert.ok(classes(html(kit.Button,{size:'sm'},'x')).includes('pointer-coarse:h-10'));
  assert.ok(classes(html(kit.Button,{size:'icon-sm','aria-label':'Stäng'},'x')).includes('pointer-coarse:size-10'));
  assert.ok(classes(html(kit.Badge,{tone:'ok'},'Redo för spel')).includes('shrink-0'),'a chip keeps its whole word');
  assert.ok(kit.chipVariants().split(/\s+/).includes('h-10'),'filter chips are 40 px');
  assert.match(kit.focusRing,/ring-sg-mark/,'focus is drawn with --sg-mark (R10)');
});

test('Card has one template, also as an inset card with a lower heading',()=>{
  const outer=html(kit.Card,{title:'Bolag och spelbord'},'x'),inset=html(kit.Card,{title:'Provbolaget',as:'article',inset:true,titleAs:'h3',aside:h(kit.Badge,null,'version 3')},'x');
  for(const markup of [outer,inset])assert.match(markup,/rounded-\[10px\] border/);
  assert.match(inset,/^<article\b[^>]*bg-sg-surface-2/);assert.match(inset,/<h3\b[^>]*>Provbolaget<\/h3>/);assert.doesNotMatch(inset,/<h2/);
});

test('AssetCard: one link covers the card, the menu stays outside it, and the rows keep their order',()=>{
  const card=html(kit.AssetCard,{title:'Elin · provdealer',href:'/admin/dealers/elin',meta:'elin-fixture',standard:'v3',
    status:h(kit.Badge,{tone:'warn',dot:true},'Klipp saknas'),usedBy:'Används av Provbolaget · 2 spelbord',
    thumbnail:h('span',{'data-portrait':'elin'}),thumbnailSide:true,menu:h('button',{type:'button','aria-label':'Åtgärder för Elin'},'⋯')},h('p',null,'Giv 1/10'));
  const links=[...card.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)];
  assert.equal(links.length,1,'one link');assert.equal(links[0][1],'Elin · provdealer','the title is the link text');
  assert.match(links[0][0],/href="\/admin\/dealers\/elin"/);assert.match(links[0][0],/after:absolute after:inset-0/,'the link covers the card');
  assert.match(links[0][0],/focus-visible:after:ring-sg-mark/,'keyboard focus is visible on the card');
  assert.doesNotMatch(links[0][1],/button/,'the menu is not inside the link');
  assert.match(card,/^<article\b[^>]*rounded-\[10px\] border border-sg-border bg-sg-surface/,'same radius, line and surface as Card');
  assert.match(card,/<h3\b[^>]*>/);assert.match(card,/font-mono[^>]*>elin-fixture</,'the meta row is mono');
  const at=text=>card.indexOf(text);
  for(const [before,after] of [['data-portrait','Elin · provdealer'],['elin-fixture','>V3<'],['>V3<','Klipp saknas'],['Klipp saknas','Giv 1/10'],['Giv 1/10','Används av']])
    assert.ok(at(before)>=0&&at(before)<at(after),`${before} comes before ${after}`);
  assert.match(html(kit.AssetCard,{title:'Bord grön',standard:'v2'}),/>Äldre \(V2\)</);
  // Without href the title is plain text and nothing is clickable.
  const plain=html(kit.AssetCard,{title:'Bord grön'});
  assert.doesNotMatch(plain,/<a\b|<button\b/);assert.doesNotMatch(plain,/border-t/,'no empty "används av" row');
});

test('EmptyState says what is missing and what makes it come, with at most one action',()=>{
  const empty=html(kit.EmptyState,{title:'Inga dealers',text:'En dealer visas här när den har skapats.',action:h(kit.Button,null,'Skapa dealer')});
  assert.match(empty,/role="status"/);assert.match(empty,/<h3\b[^>]*>Inga dealers<\/h3>/);
  assert.match(empty,/rounded-\[10px\] border border-dashed/,'the card radius, dashed');
  assert.equal([...empty.matchAll(/<button\b/g)].length,1);
});

test('Radix tabs, menu, select, checkbox and switch carry their roles and states',()=>{
  const tabs=html(kit.Tabs,{defaultValue:'a'},h(kit.TabsList,{'aria-label':'Visa'},h(kit.TabsTrigger,{value:'a'},'Bolag'),h(kit.TabsTrigger,{value:'b'},'Spelbord')),h(kit.TabsContent,{value:'a'},'Innehåll'));
  assert.match(tabs,/role="tablist"[^>]*aria-label="Visa"|aria-label="Visa"[^>]*role="tablist"/);
  assert.match(tabs,/role="tab" aria-selected="true"[^>]*data-state="active"[^>]*>Bolag</);assert.match(tabs,/role="tab" aria-selected="false"[^>]*>Spelbord</);
  assert.match(tabs,/role="tabpanel"[^>]*>Innehåll</);
  const menu=html(kit.DropdownMenu,null,h(kit.DropdownMenuTrigger,null,'Åtgärder'),h(kit.DropdownMenuContent,null,h(kit.DropdownMenuItem,null,'Öppna')));
  assert.equal(attribute(menu,'aria-haspopup'),'menu');assert.doesNotMatch(menu,/Öppna/,'a closed menu renders no items');
  const select=html(kit.Select,{defaultValue:'sv'},h(kit.SelectTrigger,{'aria-label':'Språk'},h(kit.SelectValue,null)),h(kit.SelectContent,null,h(kit.SelectItem,{value:'sv'},'Svenska')));
  assert.match(select,/role="combobox"/);assert.match(select,/aria-label="Språk"/);
  assert.match(html(kit.Checkbox,{checked:true,'aria-label':'Välj'}),/role="checkbox" aria-checked="true"/);
  assert.match(html(kit.Switch,{checked:false,'aria-label':'Öppet'}),/role="switch" aria-checked="false"/);
});

test('Field labels its control and describes it with the hint and the error',()=>{
  const field=html(kit.Field,{label:'Namn',hint:'Syns för spelarna.',error:'Namnet saknas.'},h(kit.Input,{name:'name'}));
  const id=attribute(field,'for');
  assert.ok(id);assert.match(field,new RegExp(`<input[^>]*id="${id}"`));
  const described=field.match(/<input[^>]*aria-describedby="([^"]+)"/)[1].split(' ');
  for(const part of described)assert.match(field,new RegExp(`<p id="${part}"`));
  assert.equal(described.length,2);assert.match(field,/aria-invalid="true"/);assert.match(field,/role="alert"[^>]*>Namnet saknas\./);
});

test('DataTable exposes its label, sort state and row values',()=>{
  const table=html(kit.DataTable,{label:'Bolag',rows:[{id:'a',name:'Alfa',rooms:2}],rowKey:row=>row.id,initialSort:{id:'name',dir:'asc'},columns:[
    {id:'name',header:'Bolag',sort:row=>row.name,cell:row=>row.name},{id:'rooms',header:'Spelbord',numeric:true,cell:row=>row.rooms}]});
  assert.match(table,/<table\b[^>]*aria-label="Bolag"/);assert.match(table,/aria-sort="ascending"/);
  assert.match(table,/<td\b[^>]*>Alfa<\/td>/);assert.match(table,/<td\b[^>]*>2<\/td>/);
});

test('Closed Tooltip keeps its trigger; Sheet exposes its accessible title and close action',()=>{
  const tooltip=html(kit.Tooltip,{content:'Låst av Scoutgaming'},h('button',{type:'button'},'Dealer'));
  assert.match(tooltip,/<button\b[^>]*type="button"[^>]*>Dealer<\/button>/);
  assert.doesNotMatch(tooltip,/Låst av Scoutgaming/);
  const sheet=html(kit.Sheet,{open:true,title:'Spelbord hos Alfa',description:'Bolagets spelbord.',onClose(){}},'Innehåll');
  const titleId=attribute(sheet,'aria-labelledby');
  assert.ok(titleId);assert.match(sheet,new RegExp(`<h2 id="${titleId}"[^>]*>Spelbord hos Alfa`));
  assert.match(sheet,/aria-label="Stäng panelen"/);
  assert.doesNotMatch(html(kit.Sheet,{open:false,title:'x',onClose(){}},'Innehåll'),/Innehåll|Stäng panelen/);
});
