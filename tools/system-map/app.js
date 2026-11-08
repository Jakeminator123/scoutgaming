'use strict';
(() => {
  const data = JSON.parse(document.querySelector('#atlas-data').textContent);
  const $ = selector => document.querySelector(selector);
  const nodes = new Map(data.nodes.map(n => [n.id, n]));
  const controlFiles = new Map(data.controls.files.map(n => [n.id, n]));
  const catalogueFiles = new Map(data.catalogue.files.map(n => [n.id, n]));
  const organizationFiles = new Map(data.organization.files.map(n => [n.id, n]));
  const placementNames={match:'Stämmer med läsmodellen',exception:'Dokumenterat undantag',deviation:'Avvikelse att granska',uncertain:'Regel behöver översyn',unclassified:'Oklassificerad filtyp',unruled:'Ingen deklarerad placeringsregel'};
  const reviewNames={'map-error':'Kartfel','review-needed':'Behöver granskas','not-analyzed':'Ej analyserat'};
  // The circulation: checks from tools/kretslopp-policy.json and the last saved report; absent in fixtures without the policy.
  const kretslopp=data.kretslopp&&data.kretslopp.policyState==='read'?data.kretslopp:null;
  const kretsloppStatus=check=>check.unreadable?'Rapporten kunde inte läsas':check.status==='skipped'&&check.skipped?'Hoppad: '+(kretslopp?.skippedNames?.[check.skipped]||check.skipped):check.status==='warnings'?check.warnings+' varningar':(kretslopp?.statusNames?.[check.status]||check.status);
  const documents = new Set(data.catalogue.documents);
  const illustratedGraphs = data.graphs.filter(graph=>graph.presentation==='illustrated');
  const referenceEdges = [...new Map([...data.controls.edges, ...data.catalogue.edges].map(e=>[[e.source,e.target,e.line].join('|'),e])).values()];
  const modules = new Map();
  const incoming = new Map(), outgoing = new Map();
  for (const n of data.nodes) {
    if (!modules.has(n.module)) modules.set(n.module, []);
    modules.get(n.module).push(n);
  }
  for (const edge of data.edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    if (!incoming.has(edge.target)) incoming.set(edge.target, []);
    outgoing.get(edge.source).push(edge);
    incoming.get(edge.target).push(edge);
  }
  const colors = ['#86abff', '#bd9df6', '#65d0c8', '#dfb77a', '#8dbcf2', '#e1a8ba'];
  const typeNames = {import:'Import', call:'Anrop', http:'HTTP / WS', data:'Data', test:'Test/fixtur', document:'Dokumentlänk', control:'Kontrollreferens'};
  const state = {view:'overview', chain:'team', illustrated:illustratedGraphs[0]?.id, focus:null, selected:null, filter:'all', graph:null, transform:{x:0,y:0,k:1}};
  let graphWidth = 1000, graphHeight = 720, graphBounds={x:0,y:0,width:1000,height:720};
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(label, callback, small) {
    const b = el('button', 'list-button', label);
    if (small) b.append(el('small', '', small));
    b.onclick = callback;
    return b;
  }
  function svg(tag, attrs, text) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key,value] of Object.entries(attrs || {})) n.setAttribute(key, value);
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function shorten(text, max=29) {return text.length > max ? text.slice(0,max-1)+'…' : text;}
  function badge(text, kind='') {return el('span', 'badge '+kind, text);}
  function testLabel(path){return nodes.get(path)?.testRole==='support'?'Stöd / fixtur':'Testområde · ej körstatus';}
  function closeDetail(){$('#inspector').classList.remove('open');$('.workspace').classList.remove('has-detail');}
  function note(text, kind='') {return el('div','pill-note '+kind,text);}
  function showDetail(title, label, intro) {
    const d=$('#detail');d.replaceChildren();d.append(el('div','detail-eyebrow',label));
    const close=button('Stäng detalj',closeDetail);
    close.classList.add('mobile-close');
    d.append(close,el('h2','',title));
    if(intro)d.append(el('p','intro',intro));
    $('#inspector').classList.add('open');
    $('.workspace').classList.add('has-detail');
    return d;
  }
  function proofBox(proof) {
    const p=el('div','proof');
    if(proof.symbol)p.append(el('strong','',proof.symbol+' · handgranskat funktions-/symbolnamn'));
    if(proof.line){
      const a=el('a','',proof.path+':'+proof.line);a.href=proof.url||proof.local;a.target='_blank';a.rel='noopener noreferrer';p.append(a);
      p.append(el('small','',proof.dirty?'Ändrad arbetskopia · lokal fil, raden anges ovan':'GitHub på visad SHA · kräver nät när länken öppnas'));
      if(proof.local&&proof.url){const local=el('a','','Öppna lokal fil');local.href=proof.local;local.target='_blank';local.rel='noopener';p.append(local);}
    }else p.append(el('span','',proof.path),el('small','','Kodankaret behöver översyn; ingen rad eller aktuellt bevis hävdas.'));
    return p;
  }
  function proofFor(path,line){const dirty=data.dirtyFiles.includes(path);return {path,line,dirty,local:data.root+'/'+path.split('/').map(encodeURIComponent).join('/'),url:dirty?null:'https://github.com/Jakeminator123/scoutgaming/blob/'+data.revision+'/'+path.split('/').map(encodeURIComponent).join('/')+'#L'+line};}
  function pagedList(parent, items, render, pageSize=18) {
    const box=el('div');parent.append(box);let count=0;
    const more=el('button','list-button');
    function add(){const next=items.slice(count,count+pageSize);for(const item of next)box.append(render(item));count+=next.length;more.textContent='Visa fler ('+(items.length-count)+' kvar)';if(count>=items.length)more.remove();}
    more.onclick=add;parent.append(more);add();
  }
  function relatedTests(paths) {
    const tests=new Map();
    for(const path of paths)for(const edge of incoming.get(path)||[])if(edge.type==='test')tests.set(edge.source,edge);
    return [...tests.values()];
  }
  function openPath(path){
    if(controlFiles.has(path)||documents.has(path))openControl(path);
    else if(nodes.has(path))openFile(path);
    else openUnparsed(catalogueFiles.get(path)||{id:path,extension:'dokument'});
  }
  function commandBox(command,label){
    const box=el('div','command-box');box.append(el('strong','',label));
    const field=el('textarea','command-text');field.readOnly=true;field.value=command;field.rows=2;field.setAttribute('aria-label',label);
    box.append(field,button('Markera kommando',()=>{field.focus();field.select();},'Kopiera med Ctrl+C / ⌘C'));
    return box;
  }
  function appendCommands(d,path){
    const commands=data.controls.commands.filter(c=>c.path===path);
    if(!commands.length){if(nodes.get(path)?.test)d.append(note('Ingen körregistrering stöds för denna fil i det analyserade svitregistret. Filnamn och import är inte bevis för ett körbart prov.'));return;}
    d.append(el('h3','','Provregistreringar och körväg · '+commands.length),note('Kör från repots rot. Atlas kör ingenting. Kontrollera beroenden, isolerad provmiljö och eventuell databas enligt sviten. Importreferens bevisar inte beteendetäckning eller godkänt resultat.'));
    for(const c of commands){
      const block=el('section','detail-block');block.append(badge(c.suite+' / '+c.group));
      for(const requirement of c.requirements){block.append(note(requirement.reason,'warn'));for(const p of requirement.evidence)block.append(proofBox(p));}
      if(c.command){block.append(commandBox(c.command,c.mode==='python-discover'?'Befintlig Python-upptäckt':'Riktat prov från befintlig registrering'));if(c.mode==='node-test')block.append(el('p','','Samma Node-runner, begränsad till vald fil och två testarbetare.'));}
      if(c.suiteCommand){const full=el('details');full.append(el('summary','','Visa hela svitens kommando'),commandBox(c.suiteCommand,'Hela sviten · kan vara omfattande'));block.append(full);}
      else if(c.suiteRequirement&&c.command)block.append(note(c.suiteRequirement,'warn'));
      block.append(proofBox(c.proof));
      if(c.runnerProof)block.append(proofBox(c.runnerProof));
      d.append(block);
    }
  }
  function appendControlReferences(d,path){
    const refs=referenceEdges.filter(e=>e.target===path);
    if(!refs.length)return;
    d.append(el('h3','','Dokument- och kontrollreferenser · '+refs.length));
    pagedList(d,refs,e=>button(e.source,()=>openControl(e.source),e.kind+' · rad '+e.line),8);
  }
  function openControl(path){
    state.view='network';state.focus=path;state.selected=path;
    document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view==='network')));
    $('#coverage').hidden=true;$('#canvas-wrap').hidden=false;$('#chain').hidden=true;$('#edge-filter').hidden=false;$('#back').hidden=false;
    title('Dokument och kontrollreferenser','Pilar går från refererande fil till angiven sökväg. Välj en pil för radbevis.','03 / SPÅRADE FILREFERENSER');$('#crumb').textContent=path;
    const all=referenceEdges.filter(e=>e.source===path||e.target===path);
    const neighbors=[...new Set(all.flatMap(e=>[e.source,e.target]))].filter(p=>p!==path),visible=neighbors.slice(0,36),present=new Set([path,...visible]);
    const left=visible.filter(p=>all.some(e=>e.source===p&&e.target===path)),right=visible.filter(p=>!left.includes(p));
    const node=(id,col,row)=>({id,label:id.split('/').at(-1),place:controlFiles.get(id)?.category||id,col,row});
    setGraph({id:'controls',kind:'controls',nodes:[node(path,1,Math.max(0,(Math.max(left.length,right.length)-1)/2)),...left.map((p,i)=>node(p,0,i)),...right.map((p,i)=>node(p,2,i))],edges:all.filter(e=>present.has(e.source)&&present.has(e.target)),note:'Visar '+visible.length+' av '+neighbors.length+' grannar. Alla finns i detaljlistorna. Sökvägsreferenser bevisar inte körordning eller full täckning.'});
    controlDetail(path);
  }
  function controlDetail(path){
    const control=controlFiles.get(path),d=showDetail(path,control?.category||(documents.has(path)?'DOKUMENT / LÄSANVISNING':'REFERERAD FIL'),control?.meaning||'Spårad fil med dokument- eller kontrollreferenser. En dokumentlänk bevisar inte att koden körs eller att saktexten är aktuell.');
    d.append(proofBox(control?.proof||proofFor(path,1)));
    if(nodes.has(path))d.append(button('Visa filens kodkonsumenter och testimporter',()=>openFile(path)));
    if(control?.patterns){
      d.append(note('Reglerna visas i filordning. Ingen matchlista eller privat fil läses. Negeringar, katalogkontext och andra ignorefiler kan påverka utfallet.'));
      pagedList(d,control.patterns,p=>{const block=el('div','proof');block.append(el('code','',p.pattern),el('small','','rad '+p.line));return block;},20);
    }
    for(const [heading,refs,key] of [['Refereras av',referenceEdges.filter(e=>e.target===path),'source'],['Refererar till',referenceEdges.filter(e=>e.source===path),'target']]){
      d.append(el('h3','',heading+' · '+refs.length));pagedList(d,refs,e=>button(e[key],()=>openPath(e[key]),e.kind+' · '+e.source+':'+e.line),10);
    }
    const unknown=data.catalogue.unknown.filter(e=>e.source===path);
    for(const item of unknown)d.append(note(item.reason+' · rad '+item.line,'warn'),proofBox(proofFor(path,item.line)));
    appendCommands(d,path);d.append(note(data.controls.limits));
    appendPlacement(d,path);
  }
  function title(text,sub,eyebrow){$('#title').textContent=text;$('#subtitle').textContent=sub;$('#eyebrow').textContent=eyebrow;}
  function setView(view, reset=true){
    state.view=view;state.selected=null;if(reset)state.focus=null;
    document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
    document.querySelectorAll('.domain').forEach(b=>b.classList.remove('active'));
    const listing=['start','coverage','inventory','versions','review'].includes(view);
    $('#coverage').hidden=!listing;$('#canvas-wrap').hidden=listing;
    $('#chain').hidden=!['chains','illustrated'].includes(view);$('#back').hidden=true;$('#edge-filter').hidden=listing;
    if(!$('#chain').hidden){
      const graphs=view==='illustrated'?illustratedGraphs:data.graphs.filter(g=>['code','kretslopp','environments'].includes(g.category));
      $('#chain').replaceChildren(...graphs.map(graph=>{const option=el('option','',graph.title);option.value=graph.id;return option;}));
    }
    if(view==='start'){
      title(data.start.title,'En översikt per yta med länkar till README och sakguider. AGENTS.md äger arbetsreglerna.','00 / BÖRJA HÄR');
      $('#crumb').textContent='Ytor → README och sakguider';renderStart();closeDetail();
    }else if(view==='overview'){
      title('Från spelare till serverbeslut','Följ anrop, gemensamma kontrakt och data genom produkten.','01 / SYSTEMÖVERSIKT');
      $('#crumb').textContent='Produktvägen · handgranskade samband';
      setGraph(data.graphs.find(g=>g.id==='runtime')||emptyGraph());
      showWelcome();
    }else if(view==='chains'){
      const graph=data.graphs.find(g=>g.id===state.chain)||data.graphs[0]||emptyGraph();
      title(graph.title,'En avgränsad kodkedja med riktning och återkontrollerade källankare.','02 / ANSVAR I KOD');
      $('#crumb').textContent='Handgranskad kodkedja';$('#chain').value=graph.id;setGraph(graph);showWelcome();
    }else if(view==='illustrated'){
      const graph=illustratedGraphs.find(g=>g.id===state.illustrated)||illustratedGraphs[0]||emptyGraph();
      title(graph.title,'Välj en del eller pil för kodankare, beroenden och befintliga prov.','08 / SPELKÄRNA OCH DRIFT');
      $('#crumb').textContent='Kodgräns ≠ processgräns · konfiguration ≠ observerad drift';
      $('#chain').value=graph.id;setGraph(graph);closeDetail();
    }else if(view==='network'){
      title('Kodens beroenden','Börja i en modul. Öppna en fil för dess direkta konsumenter och imports.','03 / STATISK KODINVENTERING');
      $('#crumb').textContent='Moduler · grupperade filreferenser';setGraph(moduleGraph());showWelcome();
    }else if(view==='inventory'){
      title('Hela den spårade ytan','Följ varje undermapp och se exakt vad som analyseras eller undantas.','04 / TÄCKNING');$('#crumb').textContent='Filinventering · ingen runtime- eller testtäckning';renderInventory();closeDetail();
    }else if(view==='versions'){
      title('Vilken version läser konsumenten?','Kod, kontrakt, publicerade paket och mediebytes har olika identiteter.','05 / VERSIONER');$('#crumb').textContent='Källbelagda värden och uttryckliga luckor';renderVersions();closeDetail();
    }else if(view==='review'){
      title('Vad behöver granskas?','Prioriterat källunderlag för människor och agenter. Ingen totalpoäng för produkten.','07 / GRANSKNING');$('#crumb').textContent='Kartfel → granskning → analysgränser';renderReview();closeDetail();
    }else{title('Vad finns belagt – och vad saknas?','Testreferenser och dokumenterade provkrav är ingångar till granskning, inte testresultat.','06 / PROV OCH KONTROLLER');$('#crumb').textContent='Källunderlag, inte en hälsopoäng';renderCoverage();showWelcome();}
  }
  // The start view from tools/system-map/overview.json: links are checked against Git when the map is built.
  function renderStart(){
    const c=$('#coverage');c.replaceChildren();
    if(data.start.intro)c.append(el('p','',data.start.intro));
    const grid=el('div','coverage-grid');c.append(grid);
    for(const area of data.start.areas){
      const card=el('article','coverage-card start-area');card.setAttribute('data-area',area.id);
      card.append(el('h3','',area.label),el('p','',area.summary));
      const list=el('ul');
      for(const link of area.links){
        const item=el('li');
        if(link.status==='ok'){
          const a=el('a','',link.label);a.href=link.url;a.target='_blank';a.rel='noopener';a.title=link.path+' på GitHub, revision '+data.start.revision.slice(0,12);
          const local=el('a','','lokal fil');local.href=link.local;local.target='_blank';local.rel='noopener';local.title=link.path;
          item.append(a,' · ',local);
        }else item.append(el('span','broken',link.label+' ⚠ '+link.path+': '+link.reason));
        list.append(item);
      }
      card.append(list);grid.append(card);
    }
    if(data.start.dirty)c.append(note(data.start.source+' är ändrad i arbetskopian efter revisionen; GitHub-länkarna visar revisionens filer.','warn'));
    c.append(note('Källa: '+data.start.source+'. Länkarna kontrolleras mot Git-revisionen '+data.start.revision.slice(0,12)+' när kartan byggs; det säger inte att texten är aktuell.'));
  }
  function renderReview(){
    const c=$('#coverage');c.replaceChildren();$('#metrics').replaceChildren();const review=data.reviewSummary;
    if(!review||review.schemaVersion!==1){c.append(note('Granskningsunderlaget saknas eller har en okänd version. Uppdatera kartan; ingen status kan fastställas.','warn'));return;}
    const source=review.source,tree=source.workingTree,media=source.media;
    const intro=el('section','review-intro');intro.append(el('div','eyebrow','EN ÖGONBLICKSBILD · TRE SORTERS FYND'),el('h2','','Börja med underlaget'),el('p','','Kartfel gäller referenser och ankare. Granskningsbehov kan vara ett falsklarm. Ej analyserat beskriver en avgränsning, inte ett produktfel.'));c.append(intro);
    const cards=el('div','review-cards');c.append(cards);
    const filters=el('div','review-filters');
    const category=el('select');category.setAttribute('aria-label','Filtrera granskningskategori');
    for(const [value,label] of Object.entries({all:'Alla fynd',...reviewNames})){const option=el('option','',label);option.value=value;category.append(option);}
    const search=el('input');search.type='search';search.placeholder='Sök fil, fynd eller orsak…';search.setAttribute('aria-label','Sök granskningsfynd');
    filters.append(category,search);const resultCount=el('p','review-count');resultCount.setAttribute('role','status');resultCount.setAttribute('aria-live','polite');const results=el('div','review-results');
    const descriptions={'map-error':'Referenser och ankare att rätta. Se vilken befintlig kontroll som påverkas.','review-needed':'Kontrollera tolkning, förutsättningar och aktuellt källunderlag.','not-analyzed':'Saknade analyser, regler eller körresultat. Inget godkännande antas.'};
    for(const [key,label] of Object.entries(reviewNames)){const card=el('button','review-card '+key);card.setAttribute('data-review-category',key);card.append(el('strong','',review.counts[key]),el('span','',label),el('small','',descriptions[key]));card.onclick=()=>{category.value=key;draw();};cards.append(card);}
    const freshness=el('section','review-source');
    freshness.append(el('h3','','Källa och färskhet'),el('p','breakable','Git HEAD: '+(source.revision||'Okänd')+' · Arbetskopia: '+({clean:'inga spårade ändringar vid generering',dirty:'ändrad',unknown:'okänd'}[tree.state]||'okänd')),
      el('p','','Genererad: '+(source.generatedAt||'Okänd')+' · Spårade ändringar: '+(tree.changedTrackedFiles??'Okänt')+'. Ospårade filer ingår inte.'),
      el('p','','Medieobservation: '+(media.observedAt||'Saknas')+(media.environment?' · '+media.environment:'')+(media.ageSecondsAtGeneration!==null?' · '+Math.floor(media.ageSecondsAtGeneration/86400)+' dygn gammal när kartan skapades.':'.')),
      note('Koden och medieuppgifterna har skilda tider. Ingen livejämförelse eller atomisk frysning görs. Testresultat, beteendetäckning och faktisk drift är inte verifierade.'),exportReportLink());
    c.append(freshness,filters,resultCount,results);
    function draw(){const q=search.value.trim().toLocaleLowerCase('sv'),matches=review.findings.filter(f=>(category.value==='all'||f.category===category.value)&&[f.title,f.detail,...f.evidence.map(e=>e.path)].join(' ').toLocaleLowerCase('sv').includes(q));
      for(const card of cards.querySelectorAll('button'))card.setAttribute('aria-pressed',String(card.getAttribute('data-review-category')===category.value));
      results.replaceChildren();resultCount.textContent=matches.length+' fynd i urvalet · antal är inte unika filer eller buggar';
      if(!matches.length){results.append(note('Inga matchande fynd i detta urval. Det säger inte att produktlogiken är korrekt.'));return;}
      pagedList(results,matches,f=>{const b=button(f.title,()=>openReviewFinding(f),f.evidence.map(e=>e.path+(e.line?':'+e.line:'')).join(' · ')||f.detail);b.classList.add('review-finding',f.category);b.setAttribute('data-review-id',f.id);b.append(badge(reviewNames[f.category]));return b;},25);
    }
    category.onchange=draw;search.oninput=draw;draw();
  }
  function openReviewFinding(finding){
    const d=showDetail(finding.title,reviewNames[finding.category],finding.detail);
    d.append(badge('Underlag · ej verifierad produktbugg','warn'),el('p','breakable','Fynd-ID: '+finding.id));
    d.append(note(finding.check==='always'?'Befintligt referensfel ger exitkod 1 vid generering.':finding.check==='strict-anchors'?'Den befintliga strikta ankarkontrollen ger exitkod 1. Granska referensen innan produktkod ändras.':'Detta fynd ger ingen ny CI-spärr.'));
    for(const p of finding.evidence){
      if(p.line){const box=el('div','proof'),a=el('a','',p.path+':'+p.line),path=p.path.split('/').map(encodeURIComponent).join('/');a.href=p.revision?'https://github.com/Jakeminator123/scoutgaming/blob/'+p.revision+'/'+path+'#L'+p.line:data.root+'/'+path;a.target='_blank';a.rel='noopener noreferrer';box.append(a,el('small','',p.revision?'Fil/rad på angiven Git-SHA · inte ett runtimebevis':'Arbetskopians fil · ingen exakt commitbindning hävdas'));d.append(box);}
      else d.append(note(p.path+' · Inget entydigt radankare anges.'));
      d.append(button('Öppna filens bevis och konsumenter',()=>openPath(p.path),p.path));
    }
    d.append(note('Kontrollera den faktiska konsumenten och sakguiden. Rätta felaktiga kartregler eller förbrukade samband; en modellgissning är ingen bugg och en grafkant är inget kört test.'));
  }
  function emptyGraph(){return {id:'empty',nodes:[],edges:[],note:'Inga handgranskade relationer i detta repo.'};}
  function moduleGraph(scope=null){
    const labels={apps:'Appar',packages:'Domänpaket',services:'Backend',test:'Prov & fixturer',tools:'Verktyg',ops:'Drift'};
    const groups=scope?[...modules.keys()].filter(m=>m===scope||m.startsWith(scope+'/')).sort():[...new Set([...modules.keys()].map(m=>m.split('/')[0]))].sort();
    const counts=new Map();
    for(const e of data.edges){let source=nodes.get(e.source).module,target=nodes.get(e.target).module;if(!scope){source=source.split('/')[0];target=target.split('/')[0];}if(source===target||!groups.includes(source)||!groups.includes(target))continue;const key=[source,target,e.type].join('|');if(!counts.has(key))counts.set(key,{id:key,source,target,type:e.type,level:'static',references:[]});counts.get(key).references.push(e);}
    return {id:'modules',kind:scope?'modules':'groups',nodes:groups.map((id,i)=>({id,label:scope?id.split('/').at(-1):labels[id]||id,place:scope?id:'Öppna '+id+' för moduler',col:i%3,row:Math.floor(i/3),count:scope?modules.get(id).length:data.nodes.filter(n=>n.id.startsWith(id+'/')).length})),edges:[...counts.values()].map(e=>({...e,label:e.references.length+' '+typeNames[e.type].toLowerCase()})),note:scope?'Referenser mellan moduler i '+scope+'. Välj modul för även externa konsumenter.':'Grupperade statiska referenser. Öppna en kodgrupp, därefter modul och fil.'};
  }
  function openGroup(scope){
    closeDetail();state.selected=null;
    title('Kodgrupp: '+scope,'Välj en modul för dess filer, konsumenter och testreferenser.','03 / MODULER');
    $('#crumb').textContent='Kodnät / '+scope;$('#back').hidden=false;setGraph(moduleGraph(scope));
  }
  function openModule(module){
    const files=modules.get(module)||[];const d=showDetail(module,'MODUL / KODANSVAR',files.length+' kodfiler och refererade resurser. Modulnamnet anger kodgrupp; dokumenterade ansvarsgränser finns till vänster.');
    d.append(badge(files.filter(n=>n.test).length+' testfiler'));
    const links=data.edges.filter(e=>nodes.get(e.source).module===module&&nodes.get(e.target).module!==module);
    d.append(badge(links.length+' referenser ut'));
    const consumers=[...new Set(data.edges.filter(e=>nodes.get(e.target).module===module&&nodes.get(e.source).module!==module).map(e=>nodes.get(e.source).module))];
    if(consumers.length){d.append(el('h3','','Konsumeras av moduler · '+consumers.length));pagedList(d,consumers,m=>button(m,()=>openModule(m)),8);}
    d.append(el('h3','','Filer · öppna närmaste samband'));
    pagedList(d,files,(n)=>button(n.id,()=>openFile(n.id),n.status||(n.test?testLabel(n.id):n.lines+' rader'+(n.dirty?' · ändrad arbetskopia':''))));
    d.append(note('Ingen statisk kant är inte bevis för att en fil saknar konsument.'));
  }
  function openFile(path){
    if(!nodes.has(path))return;
    state.view='network';state.focus=path;state.selected=path;
    document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view==='network')));
    $('#coverage').hidden=true;$('#canvas-wrap').hidden=false;$('#chain').hidden=true;$('#edge-filter').hidden=false;$('#back').hidden=false;
    title(nodes.get(path).label,'Direkta referenser in och ut. Pilar går från konsument till beroende.','03 / FILENS NÄRMASTE SAMBAND');$('#crumb').textContent=path;
    const ins=incoming.get(path)||[],outs=outgoing.get(path)||[];
    const ordered=[...new Set([...ins.map(e=>e.source),...outs.map(e=>e.target)])].filter(p=>p!==path);
    const visible=ordered.slice(0,36);const present=new Set([path,...visible]);
    const edges=[...new Set([...ins,...outs])].filter(e=>present.has(e.source)&&present.has(e.target)).map((e,i)=>({...e,id:'ref-'+i,label:e.mode==='dynamic'?'import()':e.mode==='type'?'typimport':typeNames[e.type],level:'static'}));
    const left=visible.filter(p=>ins.some(e=>e.source===p)),right=visible.filter(p=>!left.includes(p));
    const height=Math.max(left.length,right.length,1);
    const graph={id:'file',kind:'file',nodes:[{...nodes.get(path),place:nodes.get(path).module,col:1,row:Math.max(0,(height-1)/2),center:true},...left.map((p,i)=>({...nodes.get(p),place:nodes.get(p).module,col:0,row:i})),...right.map((p,i)=>({...nodes.get(p),place:nodes.get(p).module,col:2,row:i}))],edges,note:ordered.length>visible.length?'Visar '+visible.length+' av '+ordered.length+' grannar. Alla finns i detaljlistorna.':'Alla '+ordered.length+' direkta grannar visas. Inga transitiva anrop antas.'};
    setGraph(graph);fileDetail(path);
  }
  function fileDetail(path){
    const n=nodes.get(path),ins=incoming.get(path)||[],outs=outgoing.get(path)||[];
    const d=showDetail(n.label,'FIL / '+n.module,path);
    d.append(badge(n.test?testLabel(path):'Produkt / verktyg'),badge(n.dirty?'Ändrad arbetskopia':'Spårad fil',n.dirty?'warn':''));
    if(n.analysis==='metadata')d.append(note(n.status+' · Endast spårad sökväg. Innehåll och utgående samband har inte analyserats.','warn'));
    else d.append(proofBox(proofFor(path,1)));
    appendCommands(d,path);appendControlReferences(d,path);
    appendPlacement(d,path);
    const contracts=data.contracts.filter(c=>c.files.some(p=>path===p||path.startsWith(p+'/')));
    if(contracts.length){d.append(el('h3','','Dokumenterat ansvar'));for(const c of contracts)d.append(button(c.name,()=>openContract(c)));}
    const tests=relatedTests([path]);
    d.append(el('h3','','Direkt från testområdet · '+tests.length));
    if(tests.length)pagedList(d,tests,e=>button(e.source,()=>openFile(e.source),testLabel(e.source)+' · rad '+e.line+' · '+e.mode),8);
    else d.append(note('Ingen direkt import från testområdet hittad. Indirekta, HTTP- och browserprov kan ändå finnas.','warn'));
    d.append(el('h3','','Konsumenter · '+ins.length));
    pagedList(d,ins,e=>button(e.source,()=>openFile(e.source),typeNames[e.type]+' · rad '+e.line),10);
    d.append(el('h3','','Beroenden · '+outs.length));
    pagedList(d,outs,e=>button(e.target,()=>openFile(e.target),e.mode+' · rad '+e.line),10);
    const unknown=data.unknown.filter(e=>e.source===path);
    if(unknown.length){d.append(el('h3','','Olösta referenser · '+unknown.length));pagedList(d,unknown,e=>{const p=el('div','proof',e.reason+' · rad '+e.line);p.append(proofBox(proofFor(path,e.line)));return p;},8);}
  }
  function openContract(c){
    document.querySelectorAll('.domain').forEach(b=>b.classList.toggle('active',b.dataset.contract===c.id));
    const d=showDetail(c.name,'DOKUMENTERAT ANSVAR',c.responsibility);
    for(const [label,key] of [['Kod att börja i','code'],['Data och drift','data'],['Beteenden att verifiera','checks']]){const block=el('section','detail-block');block.append(el('h3','',label));const p=el('p');p.innerHTML=c[key];block.append(p);d.append(block);}
    d.append(note('Provbeskrivningen kommer från START-HERE. Inga prov har körts av kartgeneratorn.'));
    const files=data.nodes.filter(n=>!n.test&&c.files.some(p=>n.id===p||n.id.startsWith(p+'/')));
    const tests=relatedTests(files.map(n=>n.id));
    d.append(el('h3','','Testområdets referenser till ingångarna · '+tests.length));
    pagedList(d,tests,e=>button(e.source,()=>openFile(e.source),testLabel(e.source)+' · statisk import'),8);
    d.append(el('h3','','Inventerade ingångsfiler · '+files.length));
    pagedList(d,files,n=>button(n.id,()=>openFile(n.id)),10);
    d.append(proofBox({path:'START-HERE.md',line:c.line,local:data.root+'/START-HERE.md',url:data.sourceDirty?null:'https://github.com/Jakeminator123/scoutgaming/blob/'+data.revision+'/START-HERE.md#L'+c.line,dirty:data.sourceDirty}));
  }
  function kretsloppDetail(node){
    const check=node.id.startsWith('check:')?kretslopp?.checks.find(c=>'check:'+c.id===node.id):null;
    const run=kretslopp?.run;
    const runNote=run?'Senaste sparade körning '+(run.generatedAt||'okänd tid')+(run.revision?' på '+run.revision.slice(0,12):'')+'.':kretslopp?.reportState==='invalid'?'Den sparade rapporten kunde inte läsas.':'Ingen körning: ingen rapport finns i '+(kretslopp?.reportPath||'.cache/check-all')+'. Kör node tools/check-all.mjs.';
    if(check){
      const d=showDetail(check.label,'KRETSLOPP / KONTROLL',check.tool);
      d.append(badge(kretsloppStatus(check),check.status==='ok'?'semantic':check.status==='not-run'||check.status==='skipped'?'':'warn'),badge(check.optional?'Valfritt verktyg':'Ingår alltid'));
      d.append(note(runNote,run?'':'warn'));
      const counts=Object.entries(check.counts||{});
      if(counts.length){d.append(el('h3','','Varningar per kategori'));for(const [name,count] of counts)d.append(badge(count+' '+name,'warn'));}
      if(check.note)d.append(note(check.note,'warn'));
      d.append(el('h3','','Verktyg'));
      if(check.toolTracked)d.append(button(check.tool,()=>openPath(check.tool),'Öppna verktyget och dess konsumenter'));
      else d.append(note(check.tool+' är inte spårad i den här arbetskopian.','warn'));
      if(check.registers.length){d.append(el('h3','','Register som är sanningen'));for(const path of check.registers)d.append(button(path,()=>openPath(path),catalogueFiles.has(path)?'Öppna registret':'Ej spårad här'));}
      d.append(note(kretslopp.limits));return;
    }
    if(node.id.startsWith('register:')){openPath(node.id.slice('register:'.length));return;}
    const d=showDetail(node.label,'KRETSLOPP',node.place);
    d.append(note(runNote,run?'':'warn'));
    if(node.id==='report'){
      if(run&&run.warnings!==null)d.append(badge(run.warnings+' varningar totalt',run.warnings?'warn':'semantic'));
      const a=el('a','','Öppna '+(kretslopp.reportPath||'').replace(/\.json$/,'.md')+' lokalt');a.href=data.root+'/'+(kretslopp.reportPath||'').replace(/\.json$/,'.md');a.target='_blank';a.rel='noopener';d.append(a);
      d.append(button('tools/check-all.mjs',()=>openPath('tools/check-all.mjs'),'Verktyget som skriver rapporten'));
    }
    d.append(note(kretslopp.limits));
  }
  function showKretslopp(){state.chain='kretslopp';setView('chains');}
  // Environments and branch owners: details come prepared from the generator, no identities are derived here.
  function environmentsDetail(node){
    const env=data.environments||{};
    const d=showDetail(node.label,node.id.startsWith('owner:')?'BRANCHER / ÄGARE':'MILJÖ / TJÄNST',node.place);
    for(const [label,value] of node.details||[]){const block=el('div','proof');block.append(el('strong','',label),el('code','breakable',String(value)));d.append(block);}
    if(node.list){d.append(el('h3','','Brancher · '+node.list.length));pagedList(d,node.list,item=>el('div','proof',item),12);}
    if(!node.id.startsWith('owner:'))d.append(note(env.state==='read'?'Uppgift ur den sparade rapporten från tools/check-environments.mjs; ingen läsning gjordes vid genereringen.':(env.stateNote||'Miljöernas koppling är okänd.'),env.state==='read'?'':'warn'));
    d.append(note(env.limits||''));
  }
  function selectNode(node){
    state.selected=node.id;markSelection();
    if(state.graph.kind==='groups'){openGroup(node.id);return;}
    if(state.graph.kind==='modules'){openModule(node.id);return;}
    if(state.graph.kind==='file'){fileDetail(node.id);return;}
    if(state.graph.kind==='controls'){controlDetail(node.id);return;}
    if(state.graph.kind==='kretslopp'){kretsloppDetail(node);return;}
    if(state.graph.kind==='environments'){environmentsDetail(node);return;}
    const d=showDetail(node.label,'DEL I HANDGRANSKAD KEDJA',node.place);
    d.append(badge('Semantiskt samband','semantic'));
    if(state.graph.presentation==='illustrated'){
      d.append(badge(node.runtime),el('p','',node.isolation),el('p','',node.description));
      if(node.status==='needs-review')d.append(note('Minst en koppling behöver granskas. Beskrivningen är inte ett aktuellt verifierat besked.','warn'));
    }
    const ins=state.graph.edges.filter(e=>e.target===node.id),outs=state.graph.edges.filter(e=>e.source===node.id);
    const headings=state.graph.presentation==='illustrated'?['Inkommande samband','Utgående samband']:['Konsumenter','Anropar / använder'];
    for(const [heading,list] of [[headings[0],ins],[headings[1],outs]]){d.append(el('h3','',heading+' · '+list.length));for(const edge of list)d.append(button(edge.label,()=>selectEdge(edge),typeNames[edge.type]+' · '+(edge.status==='anchored'?'kodankare matchar':'behöver granskas')));}
    d.append(el('h3','','Filer i berörda kodbevis'));
    pagedList(d,node.files||[],path=>button(path,()=>openPath(path),'Visa konsumenter, kontrollreferenser och prov'),8);
    d.append(note('Kodankaren stödjer den handskrivna tolkningen. Generatorn avgör inte anropssemantik, aktiva flaggor eller driftsstatus.'));
  }
  function selectEdge(edge){
    state.selected=edge.id;markSelection();
    const from=state.graph.nodes.find(n=>n.id===edge.source),to=state.graph.nodes.find(n=>n.id===edge.target);
    const d=showDetail(from.label+' → '+to.label,'RIKTAD RELATION',edge.explanation||edge.label);
    if(edge.level==='kretslopp'||edge.level==='environments'){
      d.append(badge(edge.kind),badge(edge.label,edge.kind==='Varningar'&&/\d/.test(edge.label)&&!/^0 /.test(edge.label)?'warn':''));
      if(edge.conditional)d.append(badge('Uppgift saknas','warn'));
      d.append(note(edge.level==='kretslopp'?'Relationen kommer från tools/kretslopp-policy.json och den senast sparade rapporten. Den är inget kodankare och bevisar ingen körning vid genereringen.':'Relationen kommer från den sparade rapporten från tools/check-environments.mjs och inbox/people.json. Den bevisar ingen deploy eller driftstatus.'));
      d.append(button('Öppna '+from.label,()=>selectNode(from)),button('Öppna '+to.label,()=>selectNode(to)));return;
    }
    if(edge.level==='control'||edge.level==='document'){
      d.append(badge(edge.kind),note(edge.kind==='Provregistrering'?'Testfilen matchar en uttrycklig registrering i befintlig svit. Det är inte ett provresultat.':'En literal sökväg eller dokumentlänk har återfunnits. Körning, ordning och semantik har inte verifierats.'));
      for(const p of edge.evidence)d.append(proofBox(p));
      if(edge.hasFragment)d.append(note('Länken har ett ankare. Målfilen är verifierad; dokumentkontrollen granskar rubrikankaret separat.'));
      d.append(button('Öppna refererande fil',()=>openPath(edge.source)),button('Öppna refererad fil',()=>openPath(edge.target)));
      appendCommands(d,edge.target);return;
    }
    d.append(badge(typeNames[edge.type]||edge.kind),badge(edge.level==='semantic'?'Handgranskad tolkning':'Statisk syntaxreferens',edge.level==='semantic'?'semantic':''));
    if(edge.conditional)d.append(badge('Villkorad väg','warn'));
    if(edge.status==='needs-review')d.append(note('Minst ett kodankare saknas eller är tvetydigt. Relationen måste granskas igen.','warn'));
    else if(edge.level==='semantic')d.append(note('Kodankaren matchade entydigt vid generering '+data.generated+'. Detta verifierar ankaren, inte att sambandet körs eller att den handgranskade tolkningen har omprövats.'));
    if(edge.level==='static')d.append(note('En import visar en källkodsreferens. Typimport, dynamisk import och require visas separat; körning och bindning har inte bevisats.'));
    if(edge.evidence){
      d.append(el('h3','','Kodankare · '+edge.evidence.length));for(const p of edge.evidence)d.append(proofBox(p));
      const paths=[...new Set(edge.evidence.map(p=>p.path))].filter(p=>nodes.has(p)||controlFiles.has(p));
      d.append(el('h3','','Berörda filer och provreferenser'));
      for(const path of paths)d.append(button(path,()=>openPath(path),controlFiles.has(path)?'Visa kontrollreferenser och provregistreringar':relatedTests([path]).length+' direkta referenser från testområdet · inte beteendetäckning'));
    }
    if(edge.references){d.append(el('h3','','Filreferenser · '+edge.references.length));pagedList(d,edge.references,e=>{const block=el('div','detail-block');block.append(button(e.source+' → '+e.target,()=>openFile(e.source),e.mode+' · rad '+e.line),proofBox(proofFor(e.source,e.line)));return block;},10);}
    if(edge.line){d.append(proofBox(proofFor(edge.source,edge.line)),button('Öppna konsumenten',()=>openFile(edge.source)),button('Öppna beroendet',()=>openFile(edge.target)));}
  }
  function showWelcome(){
    const d=showDetail('Läs kartan i lager','UNDERLAG / '+data.revision.slice(0,12),'Börja med produktvägen, välj ett ansvar och följ sedan en kodkedja till konkreta filer.');
    d.append(el('div','detail-block'));d.lastChild.append(el('h3','','01 · Ansvar'),el('p','','De sex områdena hämtas ur START-HERE. Här finns beslut, ingångsfiler och beteenden att verifiera.'));
    for(const [name,text] of [['02 · Samband','De handgranskade kedjorna visar HTTP, anrop, import och data. Varje kodankare återkontrolleras mot arbetskopian.'],['03 · Kodnät','Automatiska JS/TS-referenser visar konsumenter, beroenden och testfiler. Öppna en modul eller sök på filnamn.']]){const b=el('div','detail-block');b.append(el('h3','',name),el('p','',text));d.append(b);}
    d.append(note('Tal är pausat enligt ansvarstabellen. Visade talvägar beskriver kodens möjligheter, inte godkänd rumsdistribution eller läppsynk.','warn'));
    d.append(button('Se inventering och begränsningar',showLimits));
    closeDetail();
  }
  function showLimits(){
    const d=showDetail('Vad underlaget säger','INVENTERING OCH BEGRÄNSNINGAR',data.limits);
    d.append(note('Frånvaro av en kant betyder aldrig att koden är död. Testreferenser är inte testtäckning eller ett godkänt resultat.','warn'));
    for(const text of ['Git-spårade JS/TS-filer under apps, packages, services, test, tools och ops kan läsas. .ignore filtrerar innehåll; spårade importmål kan fortfarande visas med bortvalsorsak. Git-ignorerade filer, privata mappar och symlänkar undantas från kartan.','Filer större än 1 MB och icke UTF-8 hoppas över. Refererade resurser kan visas som noder utan innehållsanalys; inkommande kant belägger bara konsumentens import.','Parsern känner igen vanliga import/export-from, import() med literal och require(). Mallsträngarnas interpolationer analyseras inte. Den verifierar inte namnens bindning.','Handgranskade kodankare är exakta, entydiga radmatchningar. En matchande rad garanterar inte att den semantiska beskrivningen fortfarande är korrekt.','Utdata innehåller sökvägar och radnummer, inga godtyckliga källtextutdrag eller innehållet i olösta uttryck. Externa paket räknas, men expanderas inte.'])d.append(el('p','',text));
    const block=el('div','detail-block');block.append(el('h3','','Snapshot'),el('p','',data.revision),el('p','',data.generated),el('p','',data.stats.dirty+' inventerade kodfiler ändrade efter HEAD'+(data.sourceDirty?' · START-HERE ändrad':'')));d.append(block);
    for(const [reason,count] of Object.entries(data.stats.skipped))d.append(badge(count+' '+reason,'warn'));
    d.append(button('Öppna prov och luckor',()=>setView('coverage')));
  }
  function renderInventory(){
    const c=$('#coverage');c.replaceChildren();
    const total=data.catalogue.files.length;
    const percent=(Math.floor(total/data.stats.tracked*10000)/100).toLocaleString('sv');
    c.append(note(total+' synliga + '+data.stats.excluded+' dolda = '+data.stats.tracked+' Git-spårade filer. '+percent+' % av sökvägarna visas. Detta är filinventering, inte analyserad kod eller produkttäckning.'));
    for(const [reason,count] of Object.entries(data.stats.exclusions))c.append(badge(count+' '+reason,'warn'));
    c.append(el('p','',data.catalogue.limits),note('Ospårade filer inventeras inte. Privata/Git-ignorerade sökvägar redovisas bara som antal. .ignore visar tillåtna sökvägar men undantar deras innehåll.'));
    c.append(el('h2','','Avsedd organisation och faktisk förekomst'),el('p','',data.organization.limits),exportReportLink());
    for(const [status,count] of Object.entries(data.organization.counts))c.append(badge(count+' '+placementNames[status],['deviation','uncertain','unclassified'].includes(status)?'warn':''));
    const bar=el('div','inventory-controls'),directory=el('select'),filter=el('select'),placement=el('select'),category=el('select'),query=el('input');
    directory.setAttribute('aria-label','Katalog inklusive undermappar');
    for(const row of data.catalogue.directories){const option=el('option','',(row.path==='.'?'Alla kataloger':row.path+'/')+' · '+row.total);option.value=row.path;directory.append(option);}
    const labels={all:'Alla analysnivåer',javascript:'JS/TS-referenser',document:'Dokumentlänkar',control:'Kontrollreferenser',metadata:'Enbart sökväg / undantaget innehåll'};
    filter.setAttribute('aria-label','Analysnivå');for(const [value,label] of Object.entries(labels)){const option=el('option','',label);option.value=value;filter.append(option);}
    query.type='search';query.placeholder='Filnamn eller sökväg';query.setAttribute('aria-label','Sök i filinventeringen');
    placement.setAttribute('aria-label','Placeringsstatus');for(const [value,label] of Object.entries({all:'Alla placeringsstatusar',...placementNames})){const option=el('option','',label);option.value=value;placement.append(option);}
    category.setAttribute('aria-label','Filkategori');for(const row of [{id:'all',label:'Alla filkategorier'},...data.organization.categories]){const option=el('option','',row.label);option.value=row.id;category.append(option);}
    bar.append(directory,filter,placement,category,query);c.append(bar);
    const count=el('p'),results=el('div');c.append(count,results);
    function update(){
      const q=query.value.toLocaleLowerCase('sv'),scope=directory.value;
      const files=data.catalogue.files.filter(f=>{const org=organizationFiles.get(f.id);return (scope==='.'||f.id.startsWith(scope+'/'))&&(filter.value==='all'||f.analysis===filter.value)&&(placement.value==='all'||org.status===placement.value)&&(category.value==='all'||org.category===category.value)&&f.id.toLocaleLowerCase('sv').includes(q);});
      count.textContent=files.length+' matchande filer · rekursivt i '+(scope==='.'?'repot':scope);results.replaceChildren();
      pagedList(results,files,f=>button(f.id,()=>openPlacement(f.id),placementNames[organizationFiles.get(f.id).status]+' · '+f.status+(f.dirty?' · ändrad arbetskopia':'')),25);
    }
    directory.onchange=filter.onchange=placement.onchange=category.onchange=query.oninput=update;update();
    c.append(el('h3','','Olösta dokumentreferenser · '+data.catalogue.unknown.length));
    pagedList(c,data.catalogue.unknown,u=>button(u.source+':'+u.line,()=>openPath(u.source),u.reason),8);
  }
  function exportReportLink(){
    const a=el('a','list-button','Exportera hela granskningsunderlaget (JSON)');
    a.href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(data));a.download='atlas-report.json';return a;
  }
  function appendPlacement(d,path){if(organizationFiles.has(path))d.append(button('Visa kategori, placeringsregel och undantag',()=>openPlacement(path)));}
  function openPlacement(path){
    const file=catalogueFiles.get(path),org=organizationFiles.get(path),category=data.organization.categories.find(c=>c.id===org.category);
    const d=showDetail(path,'FÖREKOMST / PLACERING',placementNames[org.status]);
    d.append(badge(category?.label||'Okänd filkategori'),note(file.status),button('Öppna fil och källrelationer',()=>openPath(path)));
    if(org.uncertainty)d.append(note(org.uncertainty,'warn'));
    if(data.organization.modelProof)d.append(el('h3','','Ändringsbar klassningsmodell'),proofBox(data.organization.modelProof));
    for(const id of org.rules){const rule=data.organization.rules.find(r=>r.id===id);d.append(el('h3','',rule.label),el('p','','Förväntade kategorier: '+rule.allow.join(', ')),note(rule.consequence));if(rule.proof)d.append(proofBox(rule.proof));else d.append(note('Regelkällan kunde inte återfinnas entydigt. Placeringen är osäker.','warn'));}
    for(const proof of org.evidence)d.append(el('h3','','Befintlig registrering / undantagskälla'),proofBox(proof));
    d.append(note('En avvikelse gör inte filen död eller raderbar. Innehållets semantiska riktighet och faktisk produktanvändning kräver separat granskning.','warn'));
  }
  const versionKinds={'package-manifest':'Programvarupaket','contract-schema':'Kontraktsschema','capability-default':'Kapabilitetens standardvärde'};
  const assetKinds={video:'Videoklipp',background:'Bakgrund',table:'Bord'};
  const consumerKinds={'published-package':'Publicerat paket','room-config':'Rumsinställning',draft:'Utkast'};
  const relationKinds={'frozen-package':'Fryst paketreferens','room-config':'Rummets konfiguration','draft-selection':'Utkastets val'};
  const selectionKinds={'latest-package':'Senaste publicerade paket','room-bound-package':'Äldre paket som ett valt rum refererar','package-binding':'Paketets rumsbindning','config-head':'Senaste konfigurationshuvud','persisted-room':'Rummets lagrade configVersion'};
  function observationNote(){
    const o=data.mediaObservation;
    return 'Daterad registerobservation · '+o.environment+' · '+o.observedAt+'. Strukturen har validerats; Atlas har inte läst databasen eller verifierat producentens uppgifter. Ingen live-, byte- eller visuell acceptans följer.';
  }
  function renderVersions(){
    const c=$('#coverage');c.replaceChildren();
    c.append(note('Git-SHA, programvarupaket, publicerad paketrevision, kontrakt och medieidentitet är olika saker. Filnamn, personnamn och v1/v2 ger inget versionsbevis.'));
    c.append(exportReportLink(),commandBox(data.regenerateCommand,'Uppdatera lokal karta och rapport · PowerShell'));
    c.append(note('Kommandot återläser repot och vald observation. Nyare databasmetadata kräver först en ny avgränsad läsning; Atlas utför ingen SQL och kör inga kommandon.'));
    const grid=el('div','coverage-grid'),repo=el('article','coverage-card'),live=el('article','coverage-card');
    repo.append(el('h3','','Kodunderlag / Git HEAD'),el('code','breakable',data.revision),el('p','',data.generated+' · '+data.stats.workingChanges+' ändrade spårade sökvägar inklusive borttagningar/dolda filer. Inventeringen följer Git-index och arbetskopian; HEAD är basrevisionen. Sökvägar/ankare återläses vid varje generering.'));
    live.append(el('h3','','Aktuell deploy-SHA'),badge('Okänd','warn'),el('p','','Källrevisionen visar inte vad som kör på Vercel eller Render. Daterat driftbevis krävs för respektive tjänst och miljö.'));
    grid.append(repo,live);c.append(grid,el('h2','','Videoklipp, bakgrunder och bord'));
    const o=data.mediaObservation;
    if(!o)c.append(note('Okänt: inget daterat medieunderlag har lästs in. Tillgångars revision/hash, rums- och paketkonsumenter kan inte härledas ur Git. Se Atlas-guiden för den minimerade läsande uppdateringsvägen.','warn'),button('Öppna observationsformat och uppdatering',()=>openPath('tools/system-map/README.md')));
    else{
      c.append(note(observationNote()),el('p','breakable',o.source.readerRevision?'Läsarens kodrevision (uppgift från producenten): '+o.source.readerPath+' @ '+o.source.readerRevision:'Query/projektionens SHA256 (inte Git-revision): '+o.source.projectionSha256));
      c.append(el('p','','Avgränsning: '+o.coverage.operatorIds.length+' bolags-id, '+o.coverage.roomIds.length+' rums-id, '+o.coverage.assetIds.length+' tillgångs-id. '+(o.coverage.completeness==='scoped'?'Producenten anger kontrollerat inom dessa urval.':'Ofullständigt urval.')));
      c.append(el('p','','Kontrollerade relationstyper: '+(o.coverage.checkedRelations.map(k=>relationKinds[k]).join(', ')||'inga')+'. Frånvaro av kant betyder aldrig oanvänd.'));
      if(o.schemaVersion===2){
        c.append(note('Lagrade referenser, ingen observerad uppspelning. Senaste paket och äldre paket som valda rum refererar ingår. Rum följs via paketbindning, konfigurationshuvud och lagrad configVersion. Bakgrund/bord i rum visar lagrets tillåtna tillgångar, inte ett bevisat renderat val.'));
        c.append(el('p','breakable','Databas/scope: '+o.target.database+' / '+o.target.environmentId+' / '+o.target.workspaceId+'. Målfilen och miljön har bundits av exportens operatör; Atlas verifierar inte Neon-projektet. Läsning: en REPEATABLE READ / READ ONLY-transaktion.'));
        c.append(note('Utanför täckningen: utkast, obundna historiska versioner, andra scope, faktisk uppspelning och Blob-bytes. Saknade poster eller överskridna gränser avbryter exporten.','warn'));
      }
      const scope=el('details');scope.append(el('summary','','Visa exakt urval'));for(const [key,label] of [['operatorIds','Bolag'],['roomIds','Rum'],['assetIds','Tillgångar']])scope.append(el('p','breakable',label+': '+(o.coverage[key].join(', ')||'inga angivna')));c.append(scope);
      const bar=el('div','inventory-controls'),kind=el('select'),query=el('input');kind.setAttribute('aria-label','Tillgångstyp');
      for(const [value,label] of Object.entries({all:'Alla tillgångstyper',...assetKinds})){const option=el('option','',label);option.value=value;kind.append(option);}
      query.type='search';query.setAttribute('aria-label','Sök tillgång, revision eller hash');query.placeholder='Tillgångs-id, revision eller SHA256';bar.append(kind,query);c.append(bar);
      const count=el('p'),results=el('div');c.append(count,results);
      function update(){const q=query.value.toLowerCase(),assets=o.assets.filter(a=>(kind.value==='all'||kind.value===a.kind)&&[a.id,a.recordRevision,a.projectRevision,a.sha256].some(v=>v?.toLowerCase().includes(q)));results.replaceChildren();count.textContent=assets.length+' observerade tillgångsversioner';pagedList(results,assets,a=>button(assetKinds[a.kind]+' · '+a.id,()=>openAsset(a.key),'Postrevision '+(a.recordRevision??'okänd')+' · Projekt '+(a.projectRevision??'okänd')+' · SHA256 '+(a.sha256?.slice(0,16)??'okänd')),18);}
      kind.onchange=query.oninput=update;update();
    }
    c.append(note('Versiongrupper, sourceTake/derivat och kalibreringsacceptans visas bara när de har verifierat produktunderlag. Ointegrerade featureförslag ingår inte. Ändrade mediebytes kräver ny relevant acceptans.'));
    const chain=data.graphs.find(g=>g.id==='version-readers');
    if(chain)c.append(button('Följ konsumentens versionsval i kod',()=>{state.chain=chain.id;setView('chains');},'Fil- och funktionsankare · statisk läsarväg'));
    c.append(el('h2','','Deklarationer i källkoden'),el('p','','Direkta filimporter visas som sökingångar. De bevisar inte att konsumenten använder en viss export eller version.'));
    for(const [kind,label] of Object.entries(versionKinds)){
      const group=el('details'),items=data.versions.filter(v=>v.kind===kind);group.append(el('summary','',label+' · '+items.length));c.append(group);
      pagedList(group,items,v=>button(v.label+' = '+v.value,()=>openSourceVersion(v),v.meaning),10);
    }
  }
  function openSourceVersion(v){
    const d=showDetail(v.label,versionKinds[v.kind],v.meaning);d.append(badge(v.value),badge('Statiskt härledd'),proofBox(v.proof),button('Följ filens konsumenter',()=>openPath(v.proof.path)));
    d.append(note('Deklarationen lästes '+data.generated+'. Konsumentens faktiska val och driftsversion är okända utan separat observation.'));
  }
  function openAsset(key){
    const o=data.mediaObservation,a=o.assets.find(item=>item.key===key),d=showDetail(a.id,assetKinds[a.kind],observationNote());
    for(const [label,value] of [['Mediepostens revision',a.recordRevision],['Projektets revision',a.projectRevision],['SHA256 för mediebytes',a.sha256]])d.append(el('h3','',label),el('code','breakable',value??'Okänd'));
    d.append(note('Identitet är inte version. Projektets revision är inte en egen revision på bakgrunden/bordet. Hashen är observerad metadata; filens bytes och visuella kvalitet är inte kontrollerade.'));
    const refs=o.relations.filter(r=>r.asset===key);d.append(el('h3','','Registerreferenser till konsumenter · '+refs.length));
    if(!refs.length)d.append(note('Ingen relation i detta avgränsade underlag. Användning utanför urvalet är okänd.','warn'));
    pagedList(d,refs,r=>{const consumer=o.consumers.find(item=>item.key===r.consumer);return button(a.id+' → '+consumer.id,()=>openConsumer(consumer.key),relationKinds[r.kind]+' · paketrevision '+(consumer.packageRevision??'okänd'));},10);
  }
  function openConsumer(key){
    const o=data.mediaObservation,consumer=o.consumers.find(item=>item.key===key),d=showDetail(consumer.id,consumerKinds[consumer.kind],observationNote());
    for(const [label,value] of [['Bolags-id',consumer.operatorId],['Publicerad paketrevision',consumer.packageRevision],['Rummets configVersion',consumer.configVersion]])d.append(el('h3','',label),el('code','breakable',String(value??'Okänd')));
    if(consumer.selections)d.append(el('h3','','Varför versionen ingår'),el('p','',consumer.selections.map(k=>selectionKinds[k]).join(', ')));
    const refs=o.relations.filter(r=>r.consumer===key);d.append(el('h3','','Observerade tillgångsversioner · '+refs.length));
    pagedList(d,refs,r=>{const a=o.assets.find(item=>item.key===r.asset);return button(consumer.id+' → '+a.id,()=>openAsset(a.key),relationKinds[r.kind]+' · '+assetKinds[a.kind]);},10);
  }
  function renderCoverage(){
    const c=$('#coverage');c.replaceChildren();
    c.append(note('Denna vy mäter referensinventeringen. Den mäter inte hur stor andel beteenden som testats, gått igenom CI eller accepterats i produkten.'));
    if(kretslopp){
      const run=kretslopp.run;
      c.append(el('h2','','Kretslopp · register, kontroller och varningar'));
      c.append(note(run?'Senaste sparade körning '+(run.generatedAt||'okänd tid')+(run.revision?' på '+run.revision.slice(0,12):'')+' · '+(run.warnings??'?')+' varningar. Rapporten är en ögonblicksbild, inte en körning vid genereringen.':kretslopp.reportState==='invalid'?'Den sparade rapporten kunde inte läsas.':'Ingen körning: kör node tools/check-all.mjs så visas utfallet här.',run?'':'warn'));
      const grid=el('div','coverage-grid kretslopp-grid');c.append(grid);
      for(const check of kretslopp.checks){
        const card=el('article','coverage-card kretslopp-card');card.setAttribute('data-kretslopp-check',check.id);card.append(el('h3','',check.label));
        card.append(badge(kretsloppStatus(check),check.status==='ok'?'semantic':check.status==='not-run'||check.status==='skipped'?'':'warn'));
        card.append(el('p','',check.tool+(check.optional?' · valfritt':'')));
        card.append(button('Visa i kedjan',()=>{showKretslopp();const node=state.graph.nodes.find(n=>n.id==='check:'+check.id);if(node)selectNode(node);}));
        if(check.toolTracked)card.append(button('Öppna verktyget',()=>openPath(check.tool)));
        grid.append(card);
      }
      c.append(el('p','',kretslopp.limits));
    }
    c.append(el('h2','','Regler, hookar och CI'),el('p','',data.controls.limits));
    const controls=el('div','coverage-grid');c.append(controls);
    for(const category of [...new Set(data.controls.files.map(f=>f.category))]){
      const files=data.controls.files.filter(f=>f.category===category),card=el('article','coverage-card');card.append(el('h3','',category+' · '+files.length));
      pagedList(card,files,f=>button(f.id,()=>openControl(f.id),f.meaning||'Visa referenser och radbevis'),5);controls.append(card);
    }
    c.append(el('h3','','Provregister · '+new Set(data.controls.commands.map(c=>c.path)).size+' matchande filer'),el('p','','Kända registreringar i .githooks/pre-commit-full kan öppnas med radbevis och markerbara kommandon. Okända kommandon och dynamisk upptäckt kompletteras inte med gissningar.'));
    const registry=el('details');registry.append(el('summary','','Bläddra bland registrerade prov'));c.append(registry);
    pagedList(registry,[...new Set(data.controls.commands.map(c=>c.path))],p=>button(p,()=>openPath(p)),12);
    c.append(el('h2','','Referenser per ansvar'));
    const grid=el('div','coverage-grid');c.append(grid);
    for(const contract of data.contracts){
      const files=data.nodes.filter(n=>!n.test&&contract.files.some(p=>n.id===p||n.id.startsWith(p+'/')));
      const referenced=files.filter(n=>relatedTests([n.id]).length);
      const card=el('article','coverage-card');card.append(el('h2','',contract.name));
      const score=el('div','score',referenced.length+' / '+files.length);score.append(el('small','','ingångsfiler med direkt referens från testområdet'));card.append(score);
      card.append(el('p','',contract.tests.length+' dokumenterade provlänkar. '+(files.length-referenced.length)+' ingångsfiler saknar sådan direkt referens. Hjälpare och fixturer ingår.'));
      card.append(button('Granska ansvar och provkrav',()=>openContract(contract)));grid.append(card);
    }
    c.append(el('h3','','Andra spårade kod- och konfigurationsfiler · '+data.otherFiles.length));
    c.append(el('p','','Sökbara till filnivå. Filtrerade källor och övriga filtyper visar bortvalsorsak. Innehållet analyseras inte; inkommande importer från analyserad JS/TS kan ändå visas.'));
    const extensionCounts=new Map();for(const f of data.otherFiles)extensionCounts.set(f.extension,(extensionCounts.get(f.extension)||0)+1);
    for(const [extension,count] of extensionCounts)c.append(badge(count+' '+extension));
    const reasonCounts=new Map();for(const u of data.unknown)reasonCounts.set(u.reason,(reasonCounts.get(u.reason)||0)+1);
    c.append(el('h3','','Olösta referenser · '+data.unknown.length));
    for(const [reason,count] of reasonCounts)c.append(badge(count+' '+reason,'warn'));
    const table=el('table','coverage-table');table.innerHTML='<thead><tr><th>Fil</th><th>Orsak</th><th>Rad</th></tr></thead>';const body=el('tbody');table.append(body);c.append(table);
    let shown=0;const more=el('button','list-button');
    function add(){for(const u of data.unknown.slice(shown,shown+30)){const tr=el('tr'),file=el('td'),reason=el('td','',u.reason),line=el('td','',String(u.line));file.append(button(u.source,()=>openFile(u.source)));tr.append(file,reason,line);body.append(tr);}shown=Math.min(shown+30,data.unknown.length);more.textContent='Visa fler olösta referenser ('+(data.unknown.length-shown)+' kvar)';if(shown>=data.unknown.length)more.remove();}
    more.onclick=add;c.append(more);add();
    if(data.issues.length){c.append(el('h3','','Källankare behöver översyn'));for(const issue of data.issues)c.append(button(issue.path,()=>{if(issue.graph==='organization'){setView('inventory');const file=data.organization.files.find(f=>f.rules.includes(issue.edge));if(file)openPlacement(file.id);return;}state.chain=issue.graph;setView(issue.graph==='runtime'?'overview':'chains');const edge=state.graph.edges.find(e=>e.id===issue.edge);if(edge)selectEdge(edge);},issue.graph+' · '+issue.reason));}
  }
  function setGraph(graph){
    state.graph=graph;draw();fit();$('#graph-caption').textContent=graph.note||'';
  }
  // Geometry only. Meaning, runtime and isolation come from the re-anchored graph,
  // never a second architecture model or a hard-coded snapshot in the renderer.
  function illustrate(group, kind, width){
    const art=svg('g',{transform:`translate(${(width-160)/2},4)`,class:'atlas-illustration','aria-hidden':'true'});
    const part=(tag,attrs)=>art.append(svg(tag,attrs));
    if(kind==='database'){
      part('path',{d:'M30 24C30 4 130 4 130 24V79C130 99 30 99 30 79Z',class:'illustration-face'});
      part('ellipse',{cx:80,cy:24,rx:50,ry:14,class:'illustration-face'});
      part('path',{d:'M30 46C30 65 130 65 130 46M30 66C30 85 130 85 130 66',class:'illustration-rule'});
      part('rect',{x:57,y:50,width:46,height:23,rx:2,class:'illustration-accent'});
    }else if(kind==='table'||kind==='browser'){
      part('rect',{x:4,y:6,width:152,height:96,rx:4,class:'illustration-face'});
      part('path',{d:'M4 20H156',class:'illustration-rule'});
      if(kind==='table'){
        part('circle',{cx:80,cy:36,r:9,class:'illustration-face'});
        part('path',{d:'M60 57V53C60 39 100 39 100 53V57Z',class:'illustration-face'});
        part('path',{d:'M15 61Q80 37 145 61L130 84Q80 101 30 84Z',class:'illustration-face'});
        for(const x of [41,75,109]){part('rect',{x,y:64,width:12,height:18,rx:1,class:'illustration-accent'});part('circle',{cx:x+6,cy:89,r:3,class:'illustration-face'});}
      }else{
        part('rect',{x:13,y:29,width:35,height:64,class:'illustration-accent'});
        part('path',{d:'M58 37H142M58 49H130M58 61H142M58 73H113M58 85H134',class:'illustration-rule'});
      }
    }else{
      part('path',{d:'M40 9L151 37 113 101 2 73Z',class:'illustration-face'});
      if(kind==='cards'){
        part('rect',{x:29,y:30,width:28,height:43,rx:2,class:'illustration-face'});
        part('rect',{x:40,y:38,width:28,height:43,rx:2,class:'illustration-accent'});
        part('path',{d:'M81 43H122M81 54H114M81 65H108',class:'illustration-rule'});
      }else if(kind==='film'){
        for(const x of [26,61,96])part('rect',{x,y:39,width:27,height:31,class:x===61?'illustration-accent':'illustration-face'});
        part('path',{d:'M25 31H130M25 78H120M34 27V35M61 27V35M88 27V35M115 27V35',class:'illustration-rule'});
      }else{
        part('path',{d:'M72 28V43M72 70V85M27 56H56M88 56H131',class:'illustration-rule'});
        part('rect',{x:56,y:40,width:34,height:32,class:'illustration-accent'});
        for(const [x,y] of [[64,21],[20,50],[122,50],[64,81]])part('rect',{x,y,width:16,height:10,class:'illustration-face'});
      }
    }
    group.append(art);
  }
  function draw(){
    const graph=state.graph,scene=$('#scene');scene.replaceChildren();
    const illustrated=graph.presentation==='illustrated';
    const size=illustrated?{w:246,h:196,gx:340,gy:290}:graph.kind==='file'?{w:232,h:76,gx:312,gy:112}:graph.id==='runtime'?{w:226,h:86,gx:300,gy:135}:{w:226,h:92,gx:306,gy:145};
    const positions=new Map(graph.nodes.map(n=>[n.id,{x:28+n.col*size.gx,y:38+n.row*size.gy,w:size.w,h:size.h}]));
    graphWidth=Math.max(600,...[...positions.values()].map(p=>p.x+p.w+50));graphHeight=Math.max(420,...[...positions.values()].map(p=>p.y+p.h+78));
    if(graph.id==='runtime'){
      scene.append(svg('text',{x:28,y:14,class:'scene-label'},'PUBLIKA YTOR → SERVERBESLUT → DATA'));
    }
    const visibleEdges=graph.edges.filter(e=>state.filter==='all'||e.type===state.filter);
    for(const [index,edge] of visibleEdges.entries()){
      const a=positions.get(edge.source),b=positions.get(edge.target);if(!a||!b)continue;
      let path,lx,ly;
      if(Math.abs(a.y-b.y)<12){
        const right=b.x>a.x,ax=right?a.x+a.w:a.x,bx=right?b.x:b.x+b.w,ay=a.y+a.h/2,by=b.y+b.h/2;
        if(Math.abs(a.x-b.x)>size.gx*1.2){const arc=Math.min(a.y,b.y)-32-(index%3)*12;path=`M ${ax} ${ay} C ${ax+(right?48:-48)} ${arc}, ${bx+(right?-48:48)} ${arc}, ${bx} ${by}`;lx=(ax+bx)/2;ly=arc+12;}
        else{path=`M ${ax} ${ay} L ${bx} ${by}`;lx=(ax+bx)/2;ly=ay-9;}
      }else if(Math.abs(a.x-b.x)<10){
        const down=b.y>a.y,ay=down?a.y+a.h:a.y,by=down?b.y:b.y+b.h;
        if(Math.abs(a.y-b.y)>size.gy*1.2){const rail=a.x+a.w+28+(index%3)*12;path=`M ${a.x+a.w} ${a.y+a.h/2} C ${rail} ${a.y+a.h/2}, ${rail} ${b.y+b.h/2}, ${b.x+b.w} ${b.y+b.h/2}`;lx=rail+5;ly=(a.y+b.y+a.h)/2;}
        else{path=`M ${a.x+a.w/2} ${ay} L ${b.x+b.w/2} ${by}`;lx=a.x+a.w/2+9;ly=(ay+by)/2;}
      }else{
        const down=b.y>a.y,ax=a.x+a.w/2,bx=b.x+b.w/2,ay=down?a.y+a.h:a.y,by=down?b.y:b.y+b.h,mid=(ay+by)/2;
        path=`M ${ax} ${ay} C ${ax} ${mid}, ${bx} ${mid}, ${bx} ${by}`;lx=(ax+bx)/2;ly=mid-8;
      }
      const g=svg('g',{class:'edge-group','data-edge':edge.id,tabindex:'0',role:'button','aria-label':`${edge.source} → ${edge.target}: ${edge.label||typeNames[edge.type]}`});
      g.append(svg('path',{d:path,class:'edge-path '+(edge.level==='semantic'?'semantic':'')+(illustrated&&edge.status==='needs-review'?' needs-review':'')}),svg('path',{d:path,class:'edge-hit'}));
      if(graph.kind!=='modules'||visibleEdges.length<20){const label=shorten(illustrated?edge.label:edge.level==='semantic'?typeNames[edge.type]:edge.label||typeNames[edge.type],illustrated?27:20),width=Math.max(64,label.length*6+20);g.append(svg('rect',{x:lx-width/2,y:ly-16,width,height:25,rx:5,fill:'transparent','pointer-events':'all',cursor:'pointer'}),svg('text',{x:lx,y:ly,class:'edge-label','text-anchor':'middle'},label));}
      g.onclick=event=>{event.stopPropagation();selectEdge(edge);};g.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectEdge(edge);}};scene.append(g);
    }
    for(const [index,n] of graph.nodes.entries()){
      const p=positions.get(n.id);const group=svg('g',{transform:`translate(${p.x},${p.y})`,class:'graph-node','data-node':n.id,tabindex:'0',role:'button','aria-label':n.label+' · '+(n.place||n.module||'')});
      if(illustrated){
        group.classList.add('illustrated-node');
        group.append(svg('rect',{width:p.w,height:p.h,rx:13,class:'illustrated-hit'}));
        illustrate(group,n.illustration,p.w);
        group.append(svg('text',{x:p.w/2,y:132,'text-anchor':'middle',class:'node-title'},shorten(n.label,30)),
          svg('text',{x:p.w/2,y:153,'text-anchor':'middle',class:'node-subtitle'},shorten(n.runtime,38)),
          svg('text',{x:p.w/2,y:174,'text-anchor':'middle',class:'node-number'},shorten(n.isolation,38)));
        if(n.status==='needs-review')group.append(svg('text',{x:p.w/2,y:194,'text-anchor':'middle',class:'illustrated-warning'},'Koppling behöver granskas'));
      }else{
      group.append(svg('rect',{width:p.w,height:p.h,rx:13,class:'node-bg'}),svg('rect',{x:0,y:18,width:3,height:p.h-36,rx:1.5,fill:n.test?'#bc9df4':colors[index%colors.length]}));
      group.append(svg('circle',{cx:23,cy:26,r:9,fill:'#2b3c59'}),svg('text',{x:23,y:30,'text-anchor':'middle',class:'node-icon'},n.test?'✓':n.id==='neon'?'▤':n.id==='blob'?'◇':'↗'));
      group.append(svg('text',{x:40,y:30,class:'node-title'},shorten(n.label,24)),svg('text',{x:17,y:54,class:'node-subtitle'},shorten(n.place||n.module||'',34)));
      if(p.h>80)group.append(svg('text',{x:17,y:77,class:'node-number'},n.count!==undefined?n.count+' filer':n.id==='engine'?'Kort · sko · saldo · utfall':n.id==='ingress'?'WebSocket · delat bord och tal':n.id==='director'||n.id==='gateway'?'Talväg · villkorad / pausad':'Välj för konsumenter och bevis'));
      }
      const title=svg('title',{},[n.label,n.place||n.module||n.id,...(illustrated?[n.runtime,n.isolation,n.description]:[])].join('\n'));group.append(title);
      group.onclick=event=>{event.stopPropagation();selectNode(n);};group.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectNode(n);}};scene.append(group);
    }
    if(!graph.nodes.length)scene.append(svg('text',{x:55,y:100,fill:'#a9b9d4'},'Inga relationer i detta underlag.'));
    markSelection();graphBounds=scene.getBBox();applyTransform();
  }
  function markSelection(){
    const related=state.graph?.edges.filter(e=>e.source===state.selected||e.target===state.selected)||[];
    const activeEdge=state.graph?.edges.find(e=>e.id===state.selected);
    document.querySelectorAll('[data-node]').forEach(n=>{const id=n.getAttribute('data-node');n.classList.toggle('selected',id===state.selected||Boolean(activeEdge&&(activeEdge.source===id||activeEdge.target===id)));n.classList.toggle('dimmed',Boolean(state.selected&&id!==state.selected&&!activeEdge&&!related.some(e=>e.source===id||e.target===id)));});
    document.querySelectorAll('[data-edge]').forEach(e=>{const selected=e.getAttribute('data-edge')===state.selected;e.querySelector('.edge-path').classList.toggle('selected',selected);e.querySelector('.edge-label')?.classList.toggle('selected',selected);e.classList.toggle('dimmed',Boolean(state.selected&&!selected&&!related.some(r=>r.id===e.getAttribute('data-edge'))));});
  }
  function applyTransform(){const t=state.transform;$('#scene').setAttribute('transform',`translate(${t.x},${t.y}) scale(${t.k})`);$('#zoom').value=Math.round(t.k*100)+'%';}
  function fit(){const rect=$('#canvas').getBoundingClientRect();if(!rect.width||!rect.height)return;const b=graphBounds,k=Math.max(.08,Math.min(1.25,(rect.width-46)/Math.max(1,b.width),(rect.height-70)/Math.max(1,b.height)));state.transform={k,x:(rect.width-b.width*k)/2-b.x*k,y:Math.max(14,(rect.height-65-b.height*k)/2)-b.y*k};applyTransform();}
  function zoom(factor,cx,cy){const rect=$('#canvas').getBoundingClientRect(),t=state.transform;cx??=rect.width/2;cy??=rect.height/2;const k=Math.max(.08,Math.min(3,t.k*factor)),ratio=k/t.k;t.x=cx-(cx-t.x)*ratio;t.y=cy-(cy-t.y)*ratio;t.k=k;applyTransform();}
  let drag=null;
  $('#canvas').addEventListener('pointerdown',event=>{if(event.target.closest('.graph-node,.edge-group'))return;drag={x:event.clientX,y:event.clientY};$('#canvas').setPointerCapture(event.pointerId);$('#canvas').classList.add('dragging');});
  $('#canvas').addEventListener('pointermove',event=>{if(!drag)return;state.transform.x+=event.clientX-drag.x;state.transform.y+=event.clientY-drag.y;drag={x:event.clientX,y:event.clientY};applyTransform();});
  function endDrag(){drag=null;$('#canvas').classList.remove('dragging');}
  $('#canvas').addEventListener('pointerup',endDrag);$('#canvas').addEventListener('pointercancel',endDrag);
  $('#canvas').addEventListener('wheel',event=>{event.preventDefault();const r=$('#canvas').getBoundingClientRect();zoom(Math.exp(-event.deltaY*.0015),event.clientX-r.left,event.clientY-r.top);},{passive:false});
  $('#plus').onclick=()=>zoom(1.2);$('#minus').onclick=()=>zoom(1/1.2);$('#fit').onclick=fit;
  $('#back').onclick=()=>setView('network');$('#help').onclick=showLimits;$('#home').onclick=event=>{event.preventDefault();setView(data.start?'start':'overview');};
  $('#edge-filter').onchange=event=>{state.filter=event.target.value;draw();};
  if(data.start){const tab=el('button','','Börja här');tab.setAttribute('data-view','start');tab.setAttribute('aria-pressed','false');$('.views').prepend(tab);}
  const reviewTab=el('button','','Granskning');reviewTab.setAttribute('data-view','review');reviewTab.setAttribute('aria-pressed','false');$('.views').append(reviewTab);
  if(illustratedGraphs.length){const tab=el('button','','Spelkärna & drift');tab.setAttribute('data-view','illustrated');tab.setAttribute('aria-pressed','false');$('.views').append(tab);}
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>setView(b.dataset.view));
  $('#chain').onchange=event=>{const illustrated=state.view==='illustrated';state[illustrated?'illustrated':'chain']=event.target.value;setView(illustrated?'illustrated':'chains');};
  $('#domain-count').textContent=String(data.contracts.length);
  data.contracts.forEach((c,i)=>{const b=el('button','domain');b.dataset.contract=c.id;const label=el('span');label.append(el('strong','',c.name),el('small','',c.files.length+' kodingångar · '+c.tests.length+' provlänkar'));b.append(el('span','index',String(i+1).padStart(2,'0')),label);b.onclick=()=>openContract(c);$('#domains').append(b);});
  let searchTimer;
  $('#search').addEventListener('input',event=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>search(event.target.value),100);});
  function search(value){
    const q=value.trim().toLocaleLowerCase('sv'),box=$('#search-results');box.replaceChildren();box.hidden=!q;if(!q)return;
    const contracts=data.contracts.filter(c=>c.responsibility.toLocaleLowerCase('sv').includes(q));
    for(const c of contracts)box.append(button(c.name,()=>openContract(c),'Ansvarsområde'));
    const found=[...new Map([...data.catalogue.files,...data.nodes,...data.controls.files].map(n=>[n.id,n])).values()].filter(n=>n.id.toLowerCase().includes(q));
    box.append(el('div','empty',found.length+' filer matchar · visar högst 60'));
    for(const n of found.slice(0,60))box.append(button(n.id,()=>{openPath(n.id);box.hidden=true;},n.category||n.status||(n.test?testLabel(n.id):'Kodfil')));
  }
  function openUnparsed(file){const d=showDetail(file.id,'INVENTERAD SÖKVÄG / '+file.extension,'Importer och anrop i filen har inte analyserats. Eventuella kontrollreferenser och uttryckliga provregistreringar visas separat.');d.append(badge(file.status||'Kodsemantik ej analyserad','warn'),note('Frånvaro av kanter säger ingenting om användning eller provtäckning.','warn'));const a=el('a','','Öppna lokal fil');a.href=data.root+'/'+file.id.split('/').map(encodeURIComponent).join('/');a.target='_blank';a.rel='noopener';d.append(a);appendCommands(d,file.id);appendControlReferences(d,file.id);appendPlacement(d,file.id);}
  for(const [number,label,warn] of [[data.stats.scanned,'inventerade JS/TS-filer'],[data.stats.edges,'statiska referenser'],[data.stats.semantic,'handgranskade samband'],[data.stats.unknown,'olösta referenser',true]]){const m=el('div','metric'+(warn?' warn':''));m.append(el('strong','',number.toLocaleString('sv')),el('span','',label));$('#metrics').append(m);}
  $('#status').textContent=(data.issues.length?data.issues.length+' kodankare behöver översyn · ':'')+data.generated+' · '+data.stats.tracked+' spårade filer · '+data.stats.excluded+' undantagna · '+data.stats.dirty+' ändrade kodfiler';
  new ResizeObserver(()=>fit()).observe($('#canvas-wrap'));
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeDetail();$('#search-results').hidden=true;}});
  setView(data.start?'start':'overview');
})();
