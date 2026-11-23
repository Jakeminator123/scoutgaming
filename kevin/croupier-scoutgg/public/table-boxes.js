import { boxLabel } from './box-label.js';
import { t as txt } from './texter.js';
// All positions share the original video's 1080 × 1920 frame.
export const NS = 'http://www.w3.org/2000/svg';
export function svgNode(tag, attributes = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  return node;
}

let CHIP_VALUES = [500,100,50,25,10,5];   // the table's rack, largest first (setChipValues)
let stackId = 0;
function chipBreakdown(amount) {
  const chips = [];
  for (const value of CHIP_VALUES) {
    while (amount >= value) { chips.push(value); amount -= value; }
  }
  if (amount > 0) chips.push(amount);
  return chips;
}

// Keep each added chip, so two clicks with $5 remain two discs, not one $10.
// A restored wager is rebuilt from its amount using the current chip rack.
export function payoutStack(stake,returned,maxLayers=12) {
  if(!Number.isFinite(stake)||!Number.isFinite(returned)||stake<=0||returned<=stake)return null;
  const unit=Math.min(...chipBreakdown(stake));
  const count=Math.ceil(returned/unit);
  return {count,unit,layers:Array.from({length:Math.min(count,maxLayers)},(_,i)=>i===Math.min(count,maxLayers)-1&&returned%unit?returned%unit:unit)};
}
// THE SIDE OF A CHIP IN A STACK (Kevin 24 Nov 00:35, with a screenshot of a won side bet: "the stack looks just black add the
// texture of chips stacked on top each other"). A stack was drawn as discs of one flat colour, one over the other, with a
// dark hairline between them: twelve black $100 chips were one black block. A real chip has a side, and the side carries
// edge spots: inserts in the rim's colour set round it. No two chips in a stack lie turned alike, so a stack reads as rows
// of staggered marks, and every chip's top rim catches a line of light. That is what is drawn now.
// The chip's top is an ellipse rx x ry (the table seen from the players' side); its side is the band between the front half
// of that ellipse and the same arc t px lower. rot (degrees) turns this chip: six spots, 26 degrees wide, 60 apart, and only
// what faces the player is drawn. Returns the paths: band (the side), spots (its marks, '' when none faces the player) and
// lip (the top rim's front half).
export function chipSide(rx, ry, t, rot = 0) {
  const f = (n) => Math.round(n * 100) / 100;
  const at = (deg) => { const r = deg * Math.PI / 180; return [rx * Math.sin(r), ry * Math.cos(r)]; };   // 0 = straight toward the player
  const lip = `M${-rx} 0A${rx} ${ry} 0 0 0 ${rx} 0`;
  const band = `${lip}V${f(t)}A${rx} ${ry} 0 0 1 ${-rx} ${f(t)}Z`;
  let spots = '';
  for (let k = 0; k < 6; k++) {
    let c = (((rot + k * 60) % 360) + 360) % 360; if (c > 180) c -= 360;     // the spot's middle, -180..180 from the front
    const a = Math.max(-90, c - 13), b = Math.min(90, c + 13); if (b - a < 2) continue;
    const top = [a, (a + b) / 2, b].map(at);
    spots += 'M' + top.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + 'L' + top.reverse().map(([x, y]) => `${f(x)} ${f(y + t)}`).join('L') + 'Z';
  }
  return { band, spots, lip };
}
function createWagerStack(className, rx, ry, step, maxLayers) {
  const node = svgNode('g', {class:className, visibility:'hidden'});
  ++stackId;
  let total = 0, chips = [], modeKey='';
  return { node, set(amount = 0, payout=null) {
    const key=payout?.key??'';
    if (amount === total&&key===modeKey) return;
    const previousLayers=Math.min(chips.length,maxLayers),animate=payout?.animate&&modeKey!==key&&total>0;
    modeKey=key;
    if (amount > total) chips.push(...chipBreakdown(amount-total));
    else {
      let remove = total-amount;
      while (remove > 0 && chips.length) {
        const last = chips.pop();
        if (last > remove) { chips.push(...chipBreakdown(last-remove)); break; }
        remove -= last;
      }
    }
    total = amount;
    node.setAttribute('visibility',amount ? 'visible' : 'hidden');
    node.setAttribute('data-chip-count',chips.length);
    node.setAttribute('data-amount',amount);
    node.replaceChildren();
    if (!amount) return;
    // Cap visible height to keep the stack inside its betting area. The top
    // always shows the full wager, including chips hidden in a taller stack.
    const stock=payout?payoutStack(payout.stake,amount):null;
    const visible = stock?.layers??chips.slice(-maxLayers);
    if(stock)node.setAttribute('data-chip-count',stock.count);
    node.setAttribute('data-visible-layers',visible.length);
    node.append(svgNode('ellipse',{class:'chip-contact-shadow',cx:1,cy:4,rx:rx+2,ry:ry+1}));
    visible.forEach((value,i)=> {
      const layer = svgNode('g',{class:'chip-stack-layer','data-denomination':value,transform:`translate(0 ${-i*step})`});
      const side = chipSide(rx, ry, step*.8, i*47 + value*13);   // every chip turned its own way (the same way each time it is drawn)
      layer.append(svgNode('ellipse',{class:'chip-edge',cy:step*.8,rx,ry}),
        svgNode('path',{class:'chip-side',d:side.band}),
        ...(side.spots ? [svgNode('path',{class:'chip-spots',d:side.spots})] : []),
        svgNode('path',{class:'chip-side-shade',d:side.band}),   // the side is round: darker toward both ends (url(#chipSide))
        svgNode('ellipse',{class:'chip-body',rx,ry}),
        svgNode('ellipse',{class:'chip-sheen',rx,ry}),   // Kevin 19 Nov: domed clay-chip highlight (url(#chipDome)) so it reads 3D, not a flat disc
        svgNode('ellipse',{class:'chip-stitch',rx:rx-3,ry:ry-2}),
        svgNode('ellipse',{class:'chip-inner-ring',rx:rx-7,ry:ry-5}),
        svgNode('path',{class:'chip-lip',d:side.lip}));          // the top rim's line of light: where one chip ends and the next begins
      if(animate&&i>=previousLayers){const drop=svgNode('g',{class:'chip-profit-drop',style:`--drop-delay:${(i-previousLayers)*65}ms`});while(layer.firstChild)drop.append(layer.firstChild);layer.append(drop);}
      node.append(layer);
    });
    node.style.setProperty('--stack-ink',`var(--chip-${visible.at(-1)}-ink,var(--design-text))`);
    node.append(svgNode('text',{class:'chip-value','text-anchor':'middle',y:-(visible.length-1)*step+(rx>30 ? 7 : 5)},amount));
  } };
}
export function createTableBoxes(svg, manifest, onSelect) {
  const targets = new Map(), stacks = new Map();
  let awards=new Map(),mains=new Map(),lastBets=[],lastActive=-1;
  svg.replaceChildren();
  if (!document.getElementById('chipDome')) {   // Kevin 19 Nov: shared clay-chip dome highlight, injected once (chip-sheen references url(#chipDome))
    const grad = svgNode('radialGradient', { id:'chipDome', cx:'38%', cy:'26%', r:'75%' });
    [['0%','#fff','.5'],['42%','#fff','.09'],['70%','#fff','0'],['100%','#000','.26']].forEach(([o,c,op]) => grad.append(svgNode('stop',{ offset:o, 'stop-color':c, 'stop-opacity':op })));
    const round = svgNode('linearGradient', { id:'chipSide', x1:'0', y1:'0', x2:'1', y2:'0' });   // a chip's side is round (chip-side-shade): dark at both ends, a streak of light left of the middle
    [['0%','#000','.5'],['24%','#fff','.2'],['52%','#000','0'],['100%','#000','.55']].forEach(([o,c,op]) => round.append(svgNode('stop',{ offset:o, 'stop-color':c, 'stop-opacity':op })));
    const defs = svgNode('defs'); defs.append(grad, round); svg.prepend(defs);
  }
  for (const deal of manifest.deal) {
    const number = deal.id.match(/^deal_pos([1-7])$/)?.[1];
    if (!number || !deal.kort) continue;
    const label = boxLabel(Number(number) - 1);   // shown number (first base = box 1)
    const { cx, cy } = deal.kort;
    const group = svgNode('g', { class: 'table-box', transform: `translate(${cx} ${cy + 108})`,
      role: 'group', 'aria-label': txt('boxAria',{box:label}), 'data-deal-id': deal.id });
    group.append(svgNode('ellipse', { class: 'table-box-hit', rx: 50, ry: 33 }));
    group.append(svgNode('ellipse', { class: 'bet-ring', rx: 48, ry: 30 }));
    const person = svgNode('g', { class: 'seat-person' });
    person.append(svgNode('ellipse', { cx: -5, cy: -7, rx: 7, ry: 6 }),
      svgNode('path', { d: 'M -19 12 C -19 -2 9 -2 9 12 M 14 -4 H 26 M 20 -10 V 2' }));
    const mainStack = createWagerStack('wager-chip',41,25,4.5,6);
    const seatStacks = {main:mainStack}; stacks.set(deal.id,seatStacks);
    group.append(person, svgNode('path',{class:'seat-check',d:'M -15 0 L -4 10 L 17 -12'}), mainStack.node, svgNode('text', { class: 'seat-number', 'text-anchor': 'middle', y: 55 }, label));
    const main=svgNode('g',{role:'button',tabindex:'0','aria-label':txt('betOnBox',{box:label}),class:'main-bet'});
    while(group.firstChild)main.append(group.firstChild);
    group.append(main);
    group.append(svgNode('text',{class:'seat-owner','text-anchor':'middle',y:77}));
    // SV2-770: once the cards are out they cover the PP / 21+3 spots, so the box's side bets are also written under it
    const sideTag=svgNode('g',{class:'side-tag',display:'none',transform:'translate(0 50)'});
    sideTag.append(svgNode('rect',{x:-60,y:-18,width:120,height:34,rx:17}),svgNode('text',{'text-anchor':'middle',y:7}));
    group.append(sideTag);
    const select = () => { if (group.getAttribute('aria-disabled') !== 'true') onSelect(deal.id, 'main'); };
    main.addEventListener('click', select);
    main.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); } });
    for(const [field,name,x] of [['pp','PP',-40],['tp','21+3',40]]) {
      const side=svgNode('g',{class:'side-bet',role:'button',tabindex:'0','aria-label':txt('sideOnBox',{bet:field==='pp'?'Perfect Pairs':name,box:label}),'data-field':field,transform:`translate(${x} -38)`});
      // Separate felt circles above-left and above-right; each owns its hit area.
      side.append(svgNode('ellipse',{class:'side-hit',rx:30,ry:22}),
        svgNode('ellipse',{class:'side-outline',rx:27,ry:18}),
        svgNode('text',{class:'side-label','text-anchor':'middle',y:6},name));
      const wager=createWagerStack('side-chip',23,15,3.5,8);
      const profit=svgNode('g',{class:'side-profit',display:'none',transform:`translate(${field==='pp'?-12:12} 155)`});
      profit.append(svgNode('rect',{x:-47,y:-18,width:94,height:29,rx:8}),svgNode('text',{'text-anchor':'middle',y:3}));
      side.append(profit);
      seatStacks[field]=wager;side.append(wager.node);
      const selectSide=()=>{if(side.getAttribute('aria-disabled')!=='true')onSelect(deal.id,field);};
      side.addEventListener('click',selectSide);side.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectSide();}});group.append(side);
    }
    // SV2-950: the insurance bet, a chip of its own beside the box (the cards lie over the felt's insurance line): there
    // from the player's yes, taken away when the dealer has no blackjack, paid 2 to 1 on the spot when she has
    const ins=svgNode('g',{class:'insurance-bet','aria-hidden':'true',transform:'translate(66 4)'});
    const insStack=createWagerStack('side-chip',23,15,3.5,8);
    ins.append(insStack.node,svgNode('text',{class:'insurance-label','text-anchor':'middle',y:36,visibility:'hidden'},'INS'));
    seatStacks.ins=insStack;group.append(ins);
    svg.append(group); targets.set(deal.id, group);
  }
  const COMPACT = Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
  let dealt = new Set();   // SV2-770: boxes with cards on the felt (shared-table.js drawCards)
  return {
    setChipValues(values) { CHIP_VALUES=[...values].sort((a,b)=>b-a); },
    setSelection(choosing,selected) {
      svg.dataset.selecting=String(choosing);
      for(const [id,group] of targets) {
        const seat=Number(id.slice(-1))-1,main=group.querySelector('.main-bet');
        group.classList.toggle('is-selected',choosing&&selected.has(seat));
        main.setAttribute('aria-label',txt(choosing?'selectBox':'betOnBox',{box:boxLabel(seat)}));
        if(choosing)main.setAttribute('aria-pressed',String(selected.has(seat)));else main.removeAttribute('aria-pressed');
        const hit=group.querySelector('.table-box-hit');hit.setAttribute('rx',choosing?60:50);hit.setAttribute('ry',choosing?45:33);
        if(choosing)for(const side of group.querySelectorAll('.side-bet'))side.setAttribute('aria-disabled','true');
      }
    },
    setPlayers(players,myId) {
      for(const [id,group] of targets) {
        const seat=Number(id.slice(-1))-1,owner=players.find(p=>p.seats.includes(seat));
        group.querySelector('.seat-owner').textContent=owner?.name??'';
        group.dataset.mine=String(owner?.id===myId);group.dataset.occupied=String(!!owner);
        // CH: a seated player opens a free box by betting on it, so its main spot stays live;
        // its side bets wait until it holds a main bet.
        const seated=players.some(p=>p.id===myId&&p.seats.length);
        if(owner && owner.id!==myId || !owner && svg.dataset.selecting!=='true' && !seated) {
          group.setAttribute('aria-disabled','true');
          for(const button of group.querySelectorAll('[role="button"]'))button.setAttribute('aria-disabled','true');
        } else if(!owner && svg.dataset.selecting!=='true') {
          for(const side of group.querySelectorAll('.side-bet'))side.setAttribute('aria-disabled','true');
        }
      }
    },
    setActive(id) {
      svg.dataset.activeDeal = targets.has(id) ? id : '';
      for (const [key, group] of targets) group.classList.toggle('is-active', key === id);
    },
    setEnabled(enabled) { for (const group of targets.values()) {
      group.setAttribute('aria-disabled', String(!enabled));group.querySelector('.main-bet').setAttribute('aria-disabled',String(!enabled));
      for(const side of group.querySelectorAll('.side-bet'))side.setAttribute('aria-disabled',String(!enabled || svg.dataset.preview==='true'));
    } },
    setPreview(preview) {
      svg.dataset.preview=String(preview);
      for (const [id, group] of targets) group.querySelector('.main-bet').setAttribute('aria-label', txt(preview ? 'dealToBox' : 'betOnBox', {box:id.slice(-1)}));
    },
    setSideAwards(wins) {
      const next=new Map(wins.map(w=>[`${w.box}:${w.field}`,w]));
      if(JSON.stringify([...next])===JSON.stringify([...awards]))return;
      awards=next;this.setBets(lastBets,lastActive);
    },
    // Main-bet verdicts once every card is on the felt (#10): a win drops its payout on the stack,
    // a loss is collected towards the dealer, a push stays.
    setMainResults(results) {
      const next=new Map(results.map(r=>[r.box,r]));
      if(JSON.stringify([...next])===JSON.stringify([...mains]))return;
      mains=next;this.setBets(lastBets,lastActive);
    },
    // SV2-770: the boxes whose cards are on the felt now; only a change redraws (drawCards calls this every frame)
    setDealt(boxes) {
      const next=new Set(boxes);
      if(next.size===dealt.size&&[...next].every(b=>dealt.has(b)))return;
      dealt=next;if(lastBets)this.setBets(lastBets,lastActive);
    },
    setBets(bets, activeSeat = -1) {
      lastBets=bets;lastActive=activeSeat;const tagged=[];
      for (const [id, group] of targets) {
        const index = Number(id.slice(-1)) - 1, bet = bets[index] ?? {};
        group.classList.toggle('is-turn', index === activeSeat);
        group.querySelector('.seat-person').setAttribute('visibility', bet.main ? 'hidden' : 'visible');
        const verdict=mains.get(index),mainWon=verdict?.returned>verdict?.stake,mainLost=verdict?.returned===0;
        group.classList.toggle('main-win',mainWon);group.classList.toggle('main-loss',mainLost);
        group.classList.toggle('no-chip-motion',verdict?.animate===false);
        stacks.get(id).main.set(mainWon?verdict.returned:bet.main||0,mainWon?verdict:null);
        tagged[index]=dealt.has(index)&&(bet.pp>0||bet.tp>0);
        // SV2-950: insOutcome 'won' is shown with the box's main verdict (her blackjack is on the felt by then)
        const insEl=group.querySelector('.insurance-bet'),insWon=bet.ins>0&&bet.insOutcome==='won'&&Boolean(verdict),insLost=bet.ins>0&&bet.insOutcome==='lost';
        insEl.classList.toggle('side-win',insWon);insEl.classList.toggle('side-loss',insLost);insEl.dataset.outcome=insWon?'won':insLost?'lost':bet.ins>0?'pending':'';
        insEl.classList.toggle('no-chip-motion',verdict?.animate===false);
        insEl.querySelector('.insurance-label').setAttribute('visibility',bet.ins>0&&!insLost?'visible':'hidden');
        stacks.get(id).ins.set(insWon?bet.ins*3:bet.ins||0,insWon?{key:`ins:${index}`,stake:bet.ins,animate:verdict?.animate!==false}:null);
      }
      // SV2-770: each dealt box with side bets says them under it ("PP $5 · 21+3 $5"). Boxes are 144 apart: alone a tag
      // stays inside the neighbour's ring (186 wide at most), beside another tag both keep to 138; a longer text is squeezed.
      for (const [id, group] of targets) {
        const index = Number(id.slice(-1)) - 1, bet = bets[index] ?? {}, tag=group.querySelector('.side-tag');
        tag.setAttribute('display',tagged[index]?'inline':'none');group.querySelector('.seat-number').setAttribute('visibility',tagged[index]?'hidden':'visible');
        if(tagged[index]){
          const text=[['pp','PP'],['tp','21+3']].filter(([f])=>bet[f]>0).map(([f,n])=>`${n} $${COMPACT.format(bet[f])}`).join(' · ');
          const label=tag.querySelector('text');label.textContent=text;label.removeAttribute('textLength');label.removeAttribute('lengthAdjust');
          // the text's own width once drawn (a guess per character squeezed even "PP $5 · 21+3 $5"); squeezed only past the room
          const room=tagged[index-1]||tagged[index+1]?138:186,natural=Math.ceil(label.getComputedTextLength?.()||text.length*11.5)+24,w=Math.min(natural,room);
          if(natural>room){label.setAttribute('textLength',w-24);label.setAttribute('lengthAdjust','spacingAndGlyphs');}
          const rect=tag.querySelector('rect');rect.setAttribute('x',-w/2);rect.setAttribute('width',w);
        }
        for(const side of group.querySelectorAll('.side-bet')) {
          const award=awards.get(`${index}:${side.dataset.field}`),won=award?.profit>0,lost=award?.returned===0,value=won?award.returned:bet[side.dataset.field]??0;
          side.classList.toggle('side-win',won);side.classList.toggle('side-loss',lost);
          side.dataset.outcome=won?'won':lost?'lost':'pending';
          side.classList.toggle('no-chip-motion',award?.animate===false);
          const label=side.querySelector('.side-profit');label.setAttribute('display',won?'inline':'none');
          if(won){label.querySelector('text').textContent='+$'+Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(award.profit);label.setAttribute('aria-label',txt('awardAria',{label:award.label,profit:'$'+award.profit,returned:'$'+award.returned}));}
          side.querySelector('.side-label').setAttribute('visibility',value&&!lost?'hidden':'visible');stacks.get(id)[side.dataset.field].set(value,won?award:null);
        }
      }
    },
  };
}
