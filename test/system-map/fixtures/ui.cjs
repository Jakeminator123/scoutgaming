// Execute the real generated UI against a small DOM double. No browser, layout or network claims.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(process.argv[2], 'utf8');
const payload = html.split('<script id="atlas-data" type="application/json">')[1].split('</script>')[0];
const script = html.split('</script><script>')[1].split('</script>')[0];
const unescape = text => text.replace(/&quot;/g,'"').replace(/&#x27;|&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.attrs={};this.dataset={};this.events={};this._text='';this._value=undefined;this.hidden=false;}
  get className(){return this.attrs.class||'';} set className(value){this.attrs.class=value;}
  get classList(){const owner=this;return {add(...values){owner.className=[...new Set([...owner.className.split(' '),...values])].join(' ');},remove(value){owner.className=owner.className.split(' ').filter(v=>v!==value).join(' ');},toggle(value,on){on??=!owner.className.split(' ').includes(value);this[on?'add':'remove'](value);}};}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  set textContent(value){this._text=String(value);this.children=[];}
  get lastChild(){return this.children.at(-1);}
  get value(){return this._value??(this.tagName==='select'?this.children[0]?.value:'')??'';}
  set value(value){this._value=String(value);}
  set innerHTML(value){this.replaceChildren();parse(value,this);}
  setAttribute(key,value){this.attrs[key]=String(value);if(key.startsWith('data-'))this.dataset[key.slice(5)]=String(value);if(key==='value')this.value=value;if(key==='hidden')this.hidden=true;}
  getAttribute(key){return this.attrs[key]??null;}
  append(...nodes){for(let node of nodes){if(typeof node==='string'){const text=new Element('#text');text.textContent=node;node=text;}node.remove();node.parent=this;this.children.push(node);}}
  prepend(node){node.remove();node.parent=this;this.children.unshift(node);}
  replaceChildren(...nodes){for(const child of this.children)child.parent=null;this.children=[];this._text='';this.append(...nodes);}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}}
  querySelectorAll(selector){const found=[];for(const child of this.children){if(matches(child,selector))found.push(child);found.push(...child.querySelectorAll(selector));}return found;}
  querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
  addEventListener(type,handler){this.events[type]=handler;}
  click(){const event={target:this,stopPropagation(){},preventDefault(){}};this.onclick?.(event);this.events.click?.(event);}
  input(value){this.value=value;this.oninput?.({target:this});this.events.input?.({target:this});}
  change(value){this.value=value;this.onchange?.({target:this});}
  getBBox(){return {x:0,y:0,width:900,height:650};}
  getBoundingClientRect(){return {x:0,y:0,left:0,top:0,width:1024,height:768};}
  focus(){} select(){} setPointerCapture(){}
}
function matches(node,selector){
  if(selector.startsWith('#'))return node.attrs.id===selector.slice(1);
  if(selector.startsWith('.'))return node.className.split(' ').includes(selector.slice(1));
  const attr=selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
  if(attr)return attr[2]===undefined?Object.hasOwn(node.attrs,attr[1]):node.attrs[attr[1]]===attr[2];
  return node.tagName===selector;
}
function parse(markup,parent){
  const stack=[parent],voids=new Set(['meta','input','br','hr','img','link']);
  for(const token of markup.matchAll(/<\/?([a-z][\w-]*)([^>]*?)>|([^<]+)/gi)){
    if(token[3]){stack.at(-1).append(unescape(token[3]));continue;}
    const tag=token[1].toLowerCase();
    if(token[0].startsWith('</')){if(stack.at(-1).tagName===tag)stack.pop();continue;}
    const node=new Element(tag);
    for(const attr of token[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g))node.setAttribute(attr[1],unescape(attr[2]??''));
    stack.at(-1).append(node);if(!voids.has(tag))stack.push(node);
  }
}
const document=new Element('document');parse(html.split('<script id="atlas-data"')[0],document);
const dataNode=new Element('script');dataNode.setAttribute('id','atlas-data');dataNode.textContent=payload;document.append(dataNode);
document.createElement=tag=>new Element(tag);document.createElementNS=(_,tag)=>new Element(tag);
vm.runInNewContext(script,{document,ResizeObserver:class{observe(){}},setTimeout:fn=>{fn();return 1;},clearTimeout(){}},{timeout:3000});
const byText=(parent,tag,text)=>parent.querySelectorAll(tag).find(n=>n.textContent.includes(text));
const view=name=>document.querySelectorAll('[data-view]').find(n=>n.dataset.view===name).click();
const detail=()=>document.querySelector('#detail');
if(process.argv[3]==='--illustrated'){
  const data=JSON.parse(payload),graphs=data.graphs.filter(g=>g.presentation==='illustrated');
  view('illustrated');
  const select=document.querySelector('#chain');
  assert.equal(select.hidden,false);
  assert.deepEqual(select.children.map(option=>option.value),graphs.map(g=>g.id));
  for(const graph of graphs){
    select.change(graph.id);
    assert.equal(document.querySelector('#title').textContent,graph.title);
    for(const node of graph.nodes){
      const item=document.querySelectorAll('[data-node]').find(n=>n.getAttribute('data-node')===node.id);
      item.onkeydown({key:'Enter',preventDefault(){}});
      for(const text of [node.runtime,node.isolation,node.description])assert.ok(detail().textContent.includes(text));
      assert.equal(/Minst en koppling behöver granskas/.test(detail().textContent),node.status==='needs-review');
    }
    const edge=graph.edges[0],proof=edge.evidence[0];
    document.querySelectorAll('[data-edge]').find(e=>e.getAttribute('data-edge')===edge.id).click();
    assert.ok(detail().textContent.includes(edge.explanation));
    const hrefs=detail().querySelectorAll('a').map(a=>a.href);
    if(edge.status==='anchored'){
      assert.ok(hrefs.includes(proof.local));
      assert.ok(hrefs.includes(proof.url));
      byText(detail(),'button',proof.path).click();
      assert.ok(detail().textContent.includes('test/feature/caller.mjs'));
      view('illustrated');
    }else{
      assert.match(detail().textContent,/saknas eller är tvetydigt/);
      assert.ok(!hrefs.some(href=>href?.includes('#L')),'missing anchors must not manufacture line links');
    }
    document.querySelector('#edge-filter').change('http');
    assert.equal(document.querySelectorAll('[data-edge]').length,0);
    document.querySelector('#edge-filter').change('data');
    assert.equal(document.querySelectorAll('[data-edge]').length,graph.edges.length);
    document.querySelector('#edge-filter').change('all');
    assert.equal(document.querySelectorAll('[data-edge]').length,graph.edges.length);
  }
  view('chains');view('illustrated');
  assert.equal(select.value,graphs.at(-1).id);
  assert.match(document.querySelector('#crumb').textContent,/konfiguration ≠ observerad drift/);
  console.log('Illustrated navigation, evidence, test references and stale state passed');
  process.exit(0);
}
if(process.argv[3]==='--start'){
  // The start view is the first tab and the default view when overview.json exists.
  const data=JSON.parse(payload),tabs=document.querySelectorAll('[data-view]');
  assert.equal(tabs[0].dataset.view,'start');
  assert.equal(tabs[0].getAttribute('aria-pressed'),'true');
  assert.equal(document.querySelector('#coverage').hidden,false);
  const cards=document.querySelectorAll('[data-area]');
  assert.deepEqual(cards.map(card=>card.getAttribute('data-area')),data.start.areas.map(area=>area.id));
  const coverage=document.querySelector('#coverage'),anchors=coverage.querySelectorAll('a'),broken=coverage.querySelectorAll('.broken');
  for(const link of data.start.areas.flatMap(area=>area.links)){
    if(link.status==='ok'){
      assert.ok(link.url.includes('/blob/'+data.start.revision+'/'),'GitHub link must use the checked revision');
      assert.ok(anchors.some(a=>a.href===link.url&&a.textContent===link.label));
      assert.ok(anchors.some(a=>a.href===link.local));
    }else{
      assert.equal(link.url,null);assert.equal(link.local,null);
      assert.ok(!anchors.some(a=>a.textContent===link.label),'a broken link must not be clickable');
      assert.ok(broken.some(span=>span.textContent.includes(link.label)&&span.textContent.includes(link.reason)));
    }
  }
  view('overview');view('start');
  assert.equal(document.querySelector('#eyebrow').textContent,'00 / BÖRJA HÄR');
  console.log('Start view passed');
  process.exit(0);
}
if(process.argv[3]==='--overview'){
  // The overview's per-node status line, as rendered from the runtime graph.
  view('overview');
  console.log(JSON.stringify(Object.fromEntries(document.querySelectorAll('[data-node]').map(n=>[n.getAttribute('data-node'),n.querySelector('.node-number')?.textContent??null]))));
  process.exit(0);
}
const reviewPayload=JSON.parse(payload),review=reviewPayload.reviewSummary;
view('review');
assert.equal(review.schemaVersion,1);
assert.match(document.querySelector('#coverage').textContent,/Ingen livejämförelse/);
assert.ok(document.querySelector('#coverage').textContent.includes(review.source.generatedAt));
assert.ok(document.querySelector('#coverage').textContent.includes(review.source.media.observedAt||'Saknas'));
const reviewFilter=document.querySelector('[aria-label="Filtrera granskningskategori"]');
for(const category of Object.keys(review.counts)){
  reviewFilter.change(category);
  assert.match(document.querySelector('.review-count').textContent,new RegExp('^'+review.counts[category]+' fynd'));
  const buttons=document.querySelectorAll('[data-review-id]');
  assert.equal(buttons.length,Math.min(25,review.counts[category]));
  assert.ok(buttons.every(b=>review.findings.find(f=>f.id===b.getAttribute('data-review-id')).category===category));
}
reviewFilter.change('all');
const reviewSearch=document.querySelector('[aria-label="Sök granskningsfynd"]');
reviewSearch.input('no-matching-finding-123');
assert.match(document.querySelector('.review-results').textContent,/Det säger inte att produktlogiken är korrekt/);
reviewSearch.input('');
const proofFinding=review.findings.find(f=>f.evidence.some(p=>p.line));
if(proofFinding){
  reviewSearch.input(proofFinding.evidence[0].path);
  const found=document.querySelectorAll('[data-review-id]').find(b=>b.getAttribute('data-review-id')===proofFinding.id);
  assert.ok(found);found.click();assert.ok(detail().textContent.includes(proofFinding.id));
  const proof=proofFinding.evidence.find(p=>p.line);
  assert.ok(detail().querySelectorAll('a').some(a=>a.href?.includes(proof.revision||proof.path.split('/').map(encodeURIComponent).join('/'))));
  byText(detail(),'button','Öppna filens bevis').click();assert.ok(detail().textContent.includes(proof.path));
}
view('review');
const reviewDownload=document.querySelectorAll('a').find(a=>a.download==='atlas-report.json');
assert.deepEqual(JSON.parse(decodeURIComponent(reviewDownload.href.split(',').slice(1).join(','))).reviewSummary,review);
if(process.argv[3]==='--review'){
  assert.ok(review.counts['map-error']>0);
  assert.equal(review.productStatus,'unknown');
  console.log('Atlas review filters, evidence and JSON export passed');process.exit(0);
}
if(process.argv[3]==='--smoke'){
  const data=JSON.parse(payload);
  view('inventory');
  assert.match(document.querySelector('#coverage').textContent,new RegExp(data.catalogue.files.length+' synliga'));
  document.querySelector('[aria-label="Katalog inklusive undermappar"]').change('docs');
  assert.match(document.querySelector('#coverage').textContent,/rekursivt i docs/);
  const doc=data.catalogue.documents.find(path=>path.startsWith('docs/'));
  assert.ok(doc);document.querySelector('#search').input(doc);
  byText(document.querySelector('#search-results'),'button',doc).click();assert.match(detail().textContent,/Dokument|dokument/);
  view('versions');
  assert.match(document.querySelector('#coverage').textContent,/Aktuell deploy-SHAOkänd/);
  if(data.mediaObservation?.schemaVersion===2){
    const o=data.mediaObservation,ref=o.relations.find(r=>o.consumers.find(c=>c.key===r.consumer)?.kind==='room-config');
    assert.match(document.querySelector('#coverage').textContent,/Lagrade referenser, ingen observerad uppspelning/);
    assert.match(document.querySelector('#coverage').textContent,/tillåtna tillgångar/);
    assert.ok(document.querySelector('#coverage').textContent.includes(o.target.environmentId));
    const asset=o.assets.find(a=>a.key===ref.asset),consumer=o.consumers.find(c=>c.key===ref.consumer);
    // Search selects the exact version key even when an id has several hashes/revisions.
    const query=document.querySelector('[aria-label="Sök tillgång, revision eller hash"]');
    assert.ok(query);query.input(asset.sha256);
    const candidates=document.querySelector('#coverage').querySelectorAll('button').filter(b=>b.textContent.includes(asset.id));
    // No fallback to the first id match: the button must carry this asset's own revisions and hash prefix.
    const versionKey=[asset.recordRevision,asset.projectRevision,asset.sha256?.slice(0,16)].filter(Boolean);
    const found=candidates.find(b=>versionKey.every(part=>b.textContent.includes(part)));
    assert.ok(found,'no search result with the exact version key '+versionKey.join(' / ')+' among '+candidates.length+' buttons for '+asset.id);found.click();
    byText(detail(),'button',asset.id+' → '+consumer.id).click();
    assert.match(detail().textContent,/Varför versionen ingår/);
    assert.ok(detail().textContent.includes(consumer.configVersion));
    byText(detail(),'button',consumer.id+' → '+asset.id).click();
    assert.ok(detail().textContent.includes(asset.sha256));
    view('versions');
  }
  if(data.mediaObservation?.assets.length){
    const asset=data.mediaObservation.assets[0];
    byText(document.querySelector('#coverage'),'button',asset.id).click();
    assert.ok(detail().textContent.includes(asset.sha256??'Okänd'));
    if(!data.mediaObservation.relations.some(r=>r.asset===asset.key))assert.match(detail().textContent,/Ingen relation i detta avgränsade underlag/);
  }
  view('chains');assert.equal(document.querySelector('#coverage').hidden,true);
  view('coverage');assert.match(document.querySelector('#coverage').textContent,/Regler, hookar och CI/);
  console.log(JSON.stringify({check:'Atlas actual HTML DOM smoke (no browser/layout)',files:data.catalogue.files.length,documents:data.catalogue.documents.length,assets:data.mediaObservation?.assets.length??0,passed:true}));
  process.exit(0);
}
view('inventory');
const directory=document.querySelector('[aria-label="Katalog inklusive undermappar"]');
directory.change('docs/deep');
assert.match(document.querySelector('#coverage').textContent,/matchande filer · rekursivt i docs\/deep/);
document.querySelector('[aria-label="Placeringsstatus"]').change('deviation');
const flagged=byText(document.querySelector('#coverage'),'button','docs/deep/accidental.sqlite');assert.ok(flagged);flagged.click();
assert.match(detail().textContent,/Avvikelse att granska/);
assert.ok(detail().querySelectorAll('a').some(a=>a.href?.includes('rules.md')));
document.querySelector('#search').input('docs/deep/read.md');
byText(document.querySelector('#search-results'),'button','docs/deep/read.md').click();
assert.match(detail().textContent,/Dokument|dokument/);
assert.ok(byText(detail(),'button','apps/ui/main.mjs'));byText(detail(),'button','apps/ui/main.mjs').click();
assert.match(detail().textContent,/apps\/ui\/main.mjs/);
view('versions');
assert.match(document.querySelector('#coverage').textContent,/Aktuell deploy-SHAOkänd/);
const data=JSON.parse(payload),download=document.querySelectorAll('a').find(a=>a.download==='atlas-report.json');
assert.deepEqual(JSON.parse(decodeURIComponent(download.href.split(',').slice(1).join(','))),data);
if(data.mediaObservation){
  byText(document.querySelector('#coverage'),'button','Postrevision rev-a').click();
  assert.match(detail().textContent,new RegExp('b'.repeat(64)));
  byText(detail(),'button','clip → fixture').click();assert.match(detail().textContent,/Publicerad paketrevision7/);
  byText(detail(),'button','fixture → clip').click();assert.match(detail().textContent,/rev-a/);
  view('versions');byText(document.querySelector('#coverage'),'button','Postrevision rev-b').click();
  assert.match(detail().textContent,/Ingen relation i detta avgränsade underlag/);
  view('versions');document.querySelector('[aria-label="Tillgångstyp"]').change('table');
  assert.match(document.querySelector('#coverage').textContent,/1 observerade tillgångsversioner/);
}else assert.match(document.querySelector('#coverage').textContent,/inget daterat medieunderlag/);
view('network');assert.equal(document.querySelector('#coverage').hidden,true);
view('coverage');assert.match(document.querySelector('#coverage').textContent,/Regler, hookar och CI/);
console.log('Atlas UI: inventory, placement, document-to-code, versions, unknowns, export and asset/consumer navigation passed (DOM double; no layout/browser assertion).');
