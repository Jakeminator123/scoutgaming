import test from 'node:test';
import assert from 'node:assert/strict';
import {mountDealerPicker,populateRehearsalDealers} from '../../services/game/public/dealer-picker.mjs';
import {mountPlayerReturn} from '../../services/game/public/player-entry-controls.mjs';
import {availableMaterialSelection} from '../../packages/presentation/contracts/material-availability.mjs';
import {
  applyTableColor, appearanceOptions, choicesStorageKey, lobbyChoiceText, mountAppearanceChoices, mountPlayerChoices, parseStoredChoices,
  readChoices, resolvePlayerSelection, sharedAppearanceStored, writeChoices,
} from '../../packages/presentation/runtime/player-choices.mjs';

const colors = ['#112233', '#aabbcc'];
const choices = {
  dealers: ['astrid', 'mei'],
  dealerDefault: 'astrid',
  tableColors: colors,
  tableDefault: '#aabbcc',
  background: { enabled: true, mode: 'baked', allowed: [], default: null },
};
const imageChoices = {
  ...choices,
  background: { enabled: true, mode: 'image', allowed: ['stad'], default: 'stad' },
};

function memory(initial = {}) {
  const data = { ...initial };
  return {
    getItem: key => (Object.hasOwn(data, key) ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: key => { delete data[key]; },
    data,
  };
}

function element() {
  return {
    tag: 'element', children: [], textContent: '', className: '', disabled: false, dataset: {},
    style: { props: {}, setProperty(name, value) { this.props[name] = value; } },
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name] ?? null; },
    remove() { this.removed = true; },
    append(...nodes) { this.children.push(...nodes); },
    querySelectorAll(selector) {
      return this.children.filter(child => selector === '.swatch' ? child.className === 'swatch' : child.tag === 'button');
    },
  };
}

function dom() {
  const anchor = { append(node) { anchor.panel = node; } };
  return {
    anchor,
    documentElement: element(),
    querySelector(selector) { return selector === '#hud-bottom' ? anchor : null; },
    getElementById(id) { return id === 'hud-bottom' ? anchor : null; },
    createElement(tag) { const node = element(); node.tag = tag; return node; },
  };
}

test('a choice outside gameChoices is dropped and the priority is URL, player, company, lane', () => {
  const key = choicesStorageKey('sg-test');
  assert.equal(key, 'croupier.choices.sg-test');
  assert.equal(choicesStorageKey('play'), 'croupier.choices.default');
  const storage = memory({ [key]: JSON.stringify({ dealer: 'vera', tableColor: '#ffffff', background: 'stad' }) });
  const dropped = resolvePlayerSelection({
    choices, search: '', stored: readChoices(storage, 'sg-test'), branding: { color: '#112233' }, currentDealer: 'astrid',
  });
  assert.equal(dropped.navigateDealer, null);
  assert.equal(dropped.tableColor, '#112233');
  assert.deepEqual(dropped.nextStored, {});
  assert.equal(dropped.backgroundDisabled, true);
  assert.equal(dropped.applyBackground, false);
  writeChoices(storage, 'sg-test', dropped.nextStored);
  assert.equal(storage.getItem(key), null);

  const url = resolvePlayerSelection({
    choices, search: '?dealer=mei&table=%23aabbcc', stored: { dealer: 'astrid', tableColor: '#112233' },
    branding: { color: '#112233' }, currentDealer: 'astrid',
  });
  assert.equal(url.navigateDealer, 'mei');
  assert.equal(url.tableColor, '#aabbcc');
  assert.deepEqual(url.nextStored, { dealer: 'mei', tableColor: '#aabbcc' });

  const player = resolvePlayerSelection({
    choices, search: '?table=classic', stored: { dealer: 'mei', tableColor: '#112233' },
    branding: { color: '#aabbcc' }, currentDealer: 'mei',
  });
  assert.equal(player.navigateDealer, null);
  assert.equal(player.tableColor, '#112233');
  assert.equal(player.dealer, 'mei');

  const company = resolvePlayerSelection({
    choices, search: '', stored: {}, branding: { color: '#112233' }, currentDealer: 'astrid',
  });
  assert.equal(company.tableColor, '#112233');

  const lane = resolvePlayerSelection({
    choices, search: '', stored: {}, branding: { color: '#00ff00' }, currentDealer: 'astrid',
  });
  assert.equal(lane.tableColor, '#aabbcc');

  const openList = resolvePlayerSelection({
    choices: { ...choices, tableColors: [], tableDefault: null },
    search: '', stored: { tableColor: '#ffffff' }, branding: { color: '#112233' }, currentDealer: 'astrid',
  });
  assert.equal(openList.tableColor, '#112233');
  assert.equal(openList.nextStored.tableColor, undefined);

  const kept = resolvePlayerSelection({
    choices: imageChoices, search: '', stored: { background: 'stad', dealer: 'nope' }, currentDealer: 'astrid',
  });
  assert.equal(kept.backgroundDisabled, false);
  assert.equal(kept.backgroundValue, 'stad');
  assert.equal(kept.applyBackground, false);
  assert.deepEqual(kept.nextStored, { background: 'stad' });
  assert.equal(parseStoredChoices('{').dealer, undefined);
});

test('baked background is disabled and an empty colour list hides the swatches', () => {
  const page = dom();
  const panel = mountPlayerChoices(page, {
    choices, currentDealer: 'astrid', tableColor: '#112233', onDealer() {}, onTableColor() {}, onBackground() {},
  });
  assert.equal(panel.children[0].textContent, 'Ditt bord');
  const rows = panel.children.filter(child => child.className === 'choice-row');
  assert.deepEqual(rows.map(row => row.children[0].textContent), ['Dealer', 'Bordsfärg', 'Bakgrund']);
  const backgroundButtons = rows[2].children.filter(child => child.tag === 'button');
  assert.equal(backgroundButtons.length, 1);
  assert.equal(backgroundButtons[0].disabled, true);
  assert.equal(backgroundButtons[0].textContent, 'Bakgrund saknas i paketet');
  assert.equal(rows[0].children.filter(child => child.tag === 'button').length, 2);

  const hidden = dom();
  mountPlayerChoices(hidden, { choices: { ...choices, tableColors: [] }, currentDealer: 'astrid' });
  const labels = hidden.anchor.panel.children.filter(child => child.className === 'choice-row').map(row => row.children[0].textContent);
  assert.deepEqual(labels, ['Dealer', 'Bakgrund']);
});

test('retired background leaves the player picker and stored choice while its permitted fallback remains',()=>{
  const background={enabled:true,mode:'image',default:'removed',allowed:['removed','retained']};
  const assets=['removed','retained'].map(id=>({id,role:'background',contentType:'image/png',label:id}));
  const original={choices:{...choices,background:structuredClone(background)},composition:{background:structuredClone(background),table:{enabled:false,default:null,allowed:[]},assets}};
  const filtered=availableMaterialSelection(original,{assets:[assets[1]]});
  assert.equal(original.choices.background.default,'removed','the captured package stays unchanged');
  const selection=resolvePlayerSelection({...filtered,currentDealer:'astrid',stored:{background:'removed'}});
  assert.equal(selection.backgroundValue,'retained');assert.equal(selection.nextStored.background,undefined);
  const panel=mountPlayerChoices(dom(),{...filtered,...selection,currentDealer:'astrid'});
  const row=panel.children.find(row=>row.children?.[0]?.textContent==='Bakgrund');
  assert.deepEqual(row.children.filter(row=>row.tag==='button').map(row=>row.dataset.background),['retained']);
  const empty=availableMaterialSelection(original,{assets:[]});
  assert.equal(resolvePlayerSelection({...empty,stored:{background:'removed'}}).backgroundValue,null);
  assert.deepEqual(empty.choices.background.allowed,[]);
});

test('table colour paints the felt mark, wallet and chip row and leaves the film alone', () => {
  const nodes = {};
  const make = () => ({ style: { props: {}, setProperty(name, value) { this.props[name] = value; } }, dataset: {} });
  for (const selector of ['#felt-brand', '#wallet', '#chip-row', 'video.local-presentation-film']) nodes[selector] = make();
  const document = {
    documentElement: make(),
    querySelector(selector) { return nodes[selector] ?? null; },
  };
  assert.equal(applyTableColor(document, 'green'), false);
  assert.equal(applyTableColor(document, '#112233'), true);
  assert.equal(document.documentElement.dataset.tableColor, '#112233');
  assert.equal(document.documentElement.style.props['--table-felt'], '#112233');
  assert.equal(nodes['#felt-brand'].style.props.color, '#112233');
  assert.equal(nodes['#wallet'].style.props['border-left-color'], '#112233');
  assert.equal(nodes['#chip-row'].style.props['box-shadow'], 'inset 0 0 0 2px #112233');
  assert.equal(nodes['video.local-presentation-film'].style.props.color, undefined);
});

test('both dealer pickers offer only the active lane dealers even without an operator', async () => {
  const DEALERS = Object.fromEntries(['vera','astrid','amira','mei'].map(key => [key,{key,name:key,base:key}]));
  for (const operator of [undefined,'north']) {
    for (const offered of [['astrid'], ['amira','mei']]) {
      const actual = [], rehearsed = [];
      const document = {createElement(){return {dataset:{},setAttribute(){},append(){}};}};
      const options={previewSession:null,entrySelection:{operator,choices:{dealers:offered}},DEALER:DEALERS[offered[0]],DEALERS,document,state:{round:null,busy:false}};
      mountDealerPicker({...options,$:()=>({appendChild(button){actual.push(button.dataset.dealer);}})});
      populateRehearsalDealers({add(option){rehearsed.push(option.value);}},options);
      assert.deepEqual(actual, offered); assert.deepEqual(rehearsed, offered);
    }
  }
});

test('the lobby text names the last dealer and table colour', () => {
  assert.equal(lobbyChoiceText(parseStoredChoices(JSON.stringify({ dealer: 'vera', tableColor: '#112233' }))), 'Dealer Vera · bord #112233');
  assert.equal(lobbyChoiceText({ dealer: 'mei' }), 'Dealer Mei');
  assert.equal(lobbyChoiceText({ dealer: 'dragge' }), 'Dealer Dragge');
  assert.equal(lobbyChoiceText({ dealer: 'ghost', tableColor: 'green', background: 'stad' }), '');
});

test('dealer buttons read the current round and busy state and keep unavailable preview dealers inert',()=>{
  const buttons=[],status={},location={search:'?rehearsal=1'},state={round:null,busy:false};
  const DEALERS={astrid:{key:'astrid',name:'Astrid'},elin:{key:'elin',name:'Elin'}};
  mountDealerPicker({document:{createElement:element},$:id=>id==='#dealer-options'?{appendChild:button=>buttons.push(button)}:status,
    entrySelection:{choices:{dealers:['astrid','elin']}},DEALERS,DEALER:DEALERS.astrid,state,location,
    previewSession:{dealerAvailability:[{id:'astrid',playable:true},{id:'elin',playable:false}]}});
  buttons[1].onclick();assert.equal(location.href,undefined);assert.equal(buttons[1].disabled,true);
  buttons[1].disabled=false;
  for(const change of [{round:{phase:'decisions'},busy:false},{round:null,busy:true}]){
    Object.assign(state,change);buttons[1].onclick();assert.equal(location.href,undefined);assert.match(status.textContent,/Finish this round/);
  }
});

test('legacy full-frame dealer scenes retain their authorized table and background controls',()=>{
  const composition={dealer:{enabled:true,compatibility:'full-frame'},table:{allowed:['table-one'],default:'table-one'},
    assets:[{id:'table-one',label:'Independent table'},{id:'stad',label:'Independent background'}]};
  const selected=resolvePlayerSelection({choices:imageChoices,currentDealer:'astrid',composition,stored:{tableAsset:'table-one',background:'stad'}});
  assert.equal(selected.tableValue,'table-one');assert.equal(selected.backgroundValue,'stad');
  assert.deepEqual(selected.nextStored,{tableAsset:'table-one',background:'stad'});
  const page=dom(),panel=mountPlayerChoices(page,{choices:imageChoices,composition,currentDealer:'astrid',tableValue:selected.tableValue,backgroundValue:selected.backgroundValue});
  const rows=panel.children.filter(row=>row.className==='choice-row');
  for(const label of ['Bord','Bakgrund']){
    const controls=rows.find(row=>row.children[0].textContent===label).children.filter(row=>row.tag==='button');
    assert.ok(controls.length>=1);assert.ok(controls.every(button=>!button.disabled));
  }
});
test('dealer footer returns to the same operator lobby',async()=>{
  for(const [entrySelection,expected] of [
    [{},'/lobby'],
    [{operator:'sg-test'},'/lobby?operator=sg-test'],
    [{operator:'sg-test',roomId:'room-evening'},'/lobby?operator=sg-test&room=room-evening'],
  ]){
    const link={};mountPlayerReturn({studioPreview:null,entrySelection,document:{querySelector:()=>link}});
    assert.equal(link.href,expected);
  }
});

test('preview keeps an incomplete registered dealer visible and disabled',()=>{
 const page=dom(),chosen=[];
 const panel=mountPlayerChoices(page,{choices:{...choices,dealers:['astrid','johanna']},currentDealer:'astrid',
  dealerAvailability:[{id:'astrid',playable:true},{id:'johanna',playable:false,reason:'studio_preview_idle_required'}],onDealer:id=>chosen.push(id)});
 const row=panel.children.find(child=>child.className==='choice-row'),buttons=row.children.filter(child=>child.tag==='button');
 assert.equal(buttons.length,2);assert.equal(buttons[1].dataset.dealer,'johanna');assert.equal(buttons[1].disabled,true);
 assert.match(buttons[1].textContent,/grundklipp saknas/);buttons[1].onclick();assert.deepEqual(chosen,[]);
});
test('preview footer returns to its saved composition without an operator link',async()=>{
 const window={};window.parent=window;
 const link={};mountPlayerReturn({window,studioPreview:{presentationLaneId:'evening'},entrySelection:{lane:'evening',dealer:'astrid',presentation:'local'},document:{querySelector:()=>link}});
 assert.equal(link.href,'/admin/compositions?composition=evening&dealer=astrid');assert.equal(link.textContent,'Till Miljö');
 // Real document validation requires a dealer; a partial caller must not serialize undefined.
 const partialLink={};mountPlayerReturn({window,studioPreview:{presentationLaneId:'evening'},entrySelection:{},document:{querySelector:()=>partialLink}});
 assert.equal(partialLink.href,'/admin/compositions?composition=evening');
});

test('the existing layer panel accepts a clear preview label and keeps the ordinary label',()=>{
 const ordinary=dom(),preview=dom();
 const base=mountPlayerChoices(ordinary,{choices,currentDealer:'astrid'});
 const configured=mountPlayerChoices(preview,{choices,currentDealer:'astrid',summaryLabel:'Bord och bakgrund'});
 assert.equal(base.children[0].textContent,'Ditt bord');
 assert.equal(configured.children[0].textContent,'Bord och bakgrund');
 assert.equal(configured.id,'player-choices');
});

test('a table clip in tablePlayback is never a player table; a stored or company choice naming it falls back to the default',()=>{
  const living={id:'living',assetId:'table-clip',trigger:{everyMs:25000},maxDurationMs:10000,cooldownMs:25000,maxPerMinute:2,maxSecondsPerMinute:20};
  const composition={dealer:{enabled:true,compatibility:'per-clip'},table:{enabled:true,allowed:['table-one','table-two','table-clip'],default:'table-one'},
    tablePlayback:{schemaVersion:1,rules:[living]},
    assets:[{id:'table-one',label:'Bord ett'},{id:'table-two',label:'Bord två'},{id:'table-clip',label:'Levande bord'}]};
  for(const input of [{stored:{tableAsset:'table-clip'}},{branding:{table:'table-clip'}},{stored:{tableAsset:'table-clip'},branding:{table:'table-clip'}}]){
    const selected=resolvePlayerSelection({choices:imageChoices,currentDealer:'astrid',composition,...input});
    assert.equal(selected.tableValue,'table-one','falls back to the default table');assert.equal(Object.hasOwn(selected.nextStored,'tableAsset'),false,'the clip is dropped from storage');
  }
  const other=resolvePlayerSelection({choices:imageChoices,currentDealer:'astrid',composition,stored:{tableAsset:'table-two'},branding:{table:'table-clip'}});
  assert.equal(other.tableValue,'table-two');assert.deepEqual(other.nextStored,{tableAsset:'table-two'});
  const company=resolvePlayerSelection({choices:imageChoices,currentDealer:'astrid',composition,branding:{table:'table-two'}});
  assert.equal(company.tableValue,'table-two','an ordinary company table still applies');
  const tables=composition=>{const page=dom(),panel=mountPlayerChoices(page,{choices:imageChoices,composition,currentDealer:'astrid',tableValue:'table-one'});
    return panel.children.find(row=>row.className==='choice-row'&&row.children[0].textContent==='Bord').children.filter(node=>node.tag==='button').map(button=>button.dataset.tableAsset);};
  assert.deepEqual(tables(composition),['table-one','table-two'],'the clip is not offered as a table');
  const {tablePlayback:_policy,...plain}=composition;
  assert.deepEqual(tables(plain),['table-one','table-two','table-clip'],'without tablePlayback every granted table is offered as before');
  assert.equal(resolvePlayerSelection({choices:imageChoices,currentDealer:'astrid',composition:plain,stored:{tableAsset:'table-clip'}}).tableValue,'table-clip');
});

const ids = ['10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a2', '10000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-0000000000b2', '10000000-0000-4000-8000-0000000000c1'];
const appearance = {
  schemaVersion: 1,
  background: { enabled: true, mode: 'image', allowed: [ids[0], ids[1], ids[4]], default: ids[0] },
  table: { enabled: true, allowed: [ids[2], ids[3]], default: ids[2] },
  dealer: { enabled: true, compatibility: 'per-clip' },
  backgroundPlayback: { schemaVersion: 1, rules: [{ assetId: ids[4] }] },
  settings: { blackjackTables: [{ tableId: ids[2] }, { tableId: ids[3] }] },
  assets: [{ id: ids[0], role: 'background', label: 'Salong' }, { id: ids[1], role: 'background', label: 'Terrass' },
    { id: ids[2], role: 'table', label: 'Bord A' }, { id: ids[3], role: 'table', label: 'Bord B' }, { id: ids[4], role: 'background', label: 'Rörelse' }],
};

test('Utseende lists the published backgrounds and tables, never a living clip or a table without its own places', () => {
  assert.deepEqual(appearanceOptions(appearance), { backgrounds: [{ id: ids[0], label: 'Salong' }, { id: ids[1], label: 'Terrass' }],
    tables: [{ id: ids[2], label: 'Bord A' }, { id: ids[3], label: 'Bord B' }] });
  const unmeasured = structuredClone(appearance); unmeasured.settings.blackjackTables = [{ tableId: ids[2] }];
  assert.deepEqual(appearanceOptions(unmeasured).tables.map(row => row.id), [ids[2]], 'a table without a measured row has no card or box places');
  assert.deepEqual(appearanceOptions({ ...appearance, background: { ...appearance.background, mode: 'baked' } }).backgrounds, [], 'a baked background is part of the film');
  assert.deepEqual(appearanceOptions(null), { backgrounds: [], tables: [] });
});

test("a shared table reads only the player's own background and table, and the choice wins over the company", () => {
  assert.deepEqual(sharedAppearanceStored({ dealer: 'mei', tableColor: '#112233', background: ids[1], tableAsset: ids[3] }), { background: ids[1], tableAsset: ids[3] });
  const choices = { dealers: [], dealerDefault: null, tableColors: [], tableDefault: null, background: { ...appearance.background } };
  const chosen = resolvePlayerSelection({ choices, composition: appearance, branding: { background: ids[0] }, stored: sharedAppearanceStored({ background: ids[1], tableAsset: ids[3] }) });
  assert.equal(chosen.backgroundValue, ids[1]); assert.equal(chosen.tableValue, ids[3]);
});

test('Utseende has Bakgrund and Bord with pressed state, and calls back once per new choice', () => {
  const document = dom(), picked = [];
  const remove = mountAppearanceChoices(document, { options: appearanceOptions(appearance), background: ids[0], table: ids[2],
    onBackground: id => picked.push(['background', id]), onTable: id => picked.push(['table', id]) });
  const panel = document.anchor.panel;
  assert.equal(panel.className, 'appearance-controls'); assert.equal(panel.children[0].textContent, 'Utseende');
  const [, backgroundRow, tableRow] = panel.children;
  assert.deepEqual([backgroundRow.attributes['aria-label'], tableRow.attributes['aria-label']], ['Bakgrund', 'Bord']);
  const buttons = row => row.children.filter(child => child.tag === 'button');
  assert.deepEqual(buttons(backgroundRow).map(button => [button.textContent, button.attributes['aria-pressed']]), [['Salong', 'true'], ['Terrass', 'false']]);
  buttons(backgroundRow)[0].onclick();
  buttons(backgroundRow)[1].onclick(); buttons(tableRow)[1].onclick();
  assert.deepEqual(picked, [['background', ids[1]], ['table', ids[3]]]);
  assert.equal(buttons(backgroundRow)[1].attributes['aria-pressed'], 'true');
  remove(); assert.equal(panel.removed, true);
});

test('Utseende shows nothing when there is nothing to choose', () => {
  const document = dom(), one = { backgrounds: [{ id: ids[0], label: 'Salong' }], tables: [{ id: ids[2], label: 'Bord A' }] };
  mountAppearanceChoices(document, { options: one });
  assert.equal(document.anchor.panel, undefined);
  mountAppearanceChoices(document, { options: one, experience: { profile: { experience: { audio: [{}] } } } });
  assert.deepEqual(document.anchor.panel.children.slice(1).map(row => row.children.map(button => button.textContent)), [['Bakgrundseffekter: på', 'Bakgrundsljud: av']]);
});
