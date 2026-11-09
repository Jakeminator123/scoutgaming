// Standalone local practice only: no stakes, wallet, server or production rules.
const SUITS = [
  {id:'spades',symbol:'♠',color:'#172d49'},
  {id:'hearts',symbol:'♥',color:'#ba3445'},
  {id:'diamonds',symbol:'♦',color:'#ba3445'},
  {id:'clubs',symbol:'♣',color:'#172d49'},
];
const RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const UINT32_RANGE = 0x100000000;

function secureUint32(){
  const word = new Uint32Array(1);
  globalThis.crypto.getRandomValues(word);
  return word[0];
}

export function randomBelow(limit,randomUint32=secureUint32){
  if(!Number.isInteger(limit)||limit<1||limit>UINT32_RANGE)throw new RangeError('Invalid random range');
  const ceiling = Math.floor(UINT32_RANGE/limit)*limit;
  let word;
  do{
    word = randomUint32();
    if(!Number.isInteger(word)||word<0||word>=UINT32_RANGE)throw new RangeError('Expected uint32 random word');
  }while(word>=ceiling);
  return word%limit;
}

export function shuffledDeck(randomUint32=secureUint32){
  const deck = SUITS.flatMap(suit=>RANKS.map(rank=>({rank,suit:suit.id,label:rank+suit.symbol})));
  for(let index=deck.length-1;index>0;index--){
    const other = randomBelow(index+1,randomUint32);
    [deck[index],deck[other]] = [deck[other],deck[index]];
  }
  return deck;
}

export function handValue(cards){
  let total=0,aces=0;
  for(const card of cards){
    if(card.hidden)continue;
    if(card.rank==='A'){total+=11;aces++;}
    else total+=['J','Q','K'].includes(card.rank)?10:Number(card.rank);
  }
  while(total>21&&aces){total-=10;aces--;}
  return {total,soft:aces>0,blackjack:cards.length===2&&total===21};
}

// RNG injection belongs only to this local practice helper, for repeatable tests.
export function createPracticeRound({randomUint32=secureUint32}={}){
  let deck=[],player=[],dealer=[],phase='idle',message='Lokal träning utan insatser. Dela en ny hand.';
  function finish(text){phase='done';message=text;}
  function compare(){
    const p=handValue(player).total,d=handValue(dealer).total;
    finish(d>21?'Dealern blev tjock. Du vann handen.':p>d?'Du vann handen.':p<d?'Dealern vann handen.':'Lika — handen slutade oavgjort.');
  }
  function stand(){
    if(phase!=='player')return state();
    while(handValue(dealer).total<17)dealer.push(deck.pop());
    compare();return state();
  }
  function state(){
    const playerCards=player.map(card=>({...card}));
    const dealerCards=dealer.map((card,index)=>phase==='player'&&index===1?{hidden:true}:{...card});
    return {phase,playerTotal:handValue(playerCards).total,dealerTotal:handValue(dealerCards).total,
      playerCards,dealerCards,message,canHit:phase==='player'&&handValue(player).total<21,canStand:phase==='player'};
  }
  return {
    newRound(){
      deck=shuffledDeck(randomUint32);player=[];dealer=[];
      player.push(deck.pop());dealer.push(deck.pop());player.push(deck.pop());dealer.push(deck.pop());
      phase='player';message='Dra ett kort eller stanna. Dealern stannar på alla 17.';
      const p=handValue(player).blackjack,d=handValue(dealer).blackjack;
      if(p||d)finish(p&&d?'Båda har blackjack — oavgjort.':p?'Blackjack! Du vann handen.':'Dealern har blackjack.');
      return state();
    },
    hit(){
      if(phase!=='player')return state();
      player.push(deck.pop());
      const total=handValue(player).total;
      if(total>21)finish('Du blev tjock. Dealern vann handen.');
      else if(total===21)return stand();
      return state();
    },
    stand,
    clear(){deck=[];player=[];dealer=[];phase='idle';message='Lokal träning utan insatser. Dela en ny hand.';return state();},
    get state(){return state();},
    get cards(){return {player:player.map(card=>({...card})),dealer:dealer.map(card=>({...card}))};},
  };
}

function cardCanvas(card){
  const canvas=document.createElement('canvas');canvas.width=384;canvas.height=576;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fdfcf7';ctx.fillRect(0,0,384,576);
  ctx.strokeStyle='#d3cbbb';ctx.lineWidth=3;ctx.strokeRect(9,9,366,558);
  if(!card){
    ctx.fillStyle='#18344f';ctx.fillRect(22,22,340,532);
    ctx.strokeStyle='#628497';ctx.lineWidth=2;
    ctx.save();ctx.beginPath();ctx.rect(22,22,340,532);ctx.clip();
    for(let i=-560;i<960;i+=22){ctx.beginPath();ctx.moveTo(i,22);ctx.lineTo(i+532,554);ctx.stroke();ctx.beginPath();ctx.moveTo(i,22);ctx.lineTo(i-532,554);ctx.stroke();}
    ctx.restore();ctx.fillStyle='#e4dcc1';ctx.beginPath();ctx.ellipse(192,288,61,84,0,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#18344f';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='78px Georgia, serif';ctx.fillText('♠',192,286);
    return canvas;
  }
  const suit=SUITS.find(item=>item.id===card.suit);
  ctx.fillStyle=suit.color;ctx.textAlign='center';ctx.textBaseline='middle';
  function corner(){ctx.font='bold 62px Georgia, serif';ctx.fillText(card.rank,49,56);ctx.font='55px Georgia, serif';ctx.fillText(suit.symbol,49,115);}
  corner();ctx.save();ctx.translate(384,576);ctx.rotate(Math.PI);corner();ctx.restore();
  if(['J','Q','K'].includes(card.rank)){
    ctx.strokeStyle=suit.color;ctx.lineWidth=3;ctx.strokeRect(101,146,182,284);
    ctx.font='bold 128px Georgia, serif';ctx.fillText(card.rank,192,253);ctx.font='88px Georgia, serif';ctx.fillText(suit.symbol,192,363);
  }else{
    const count=card.rank==='A'?1:Number(card.rank);
    const layouts={1:[[.5,.5]],2:[[.5,.24],[.5,.76]],3:[[.5,.24],[.5,.5],[.5,.76]],
      4:[[.31,.24],[.69,.24],[.31,.76],[.69,.76]],
      5:[[.31,.24],[.69,.24],[.5,.5],[.31,.76],[.69,.76]],
      6:[[.31,.24],[.69,.24],[.31,.5],[.69,.5],[.31,.76],[.69,.76]],
      7:[[.31,.24],[.69,.24],[.5,.37],[.31,.5],[.69,.5],[.31,.76],[.69,.76]],
      8:[[.31,.24],[.69,.24],[.5,.37],[.31,.5],[.69,.5],[.5,.63],[.31,.76],[.69,.76]],
      9:[[.31,.22],[.69,.22],[.31,.41],[.69,.41],[.5,.5],[.31,.59],[.69,.59],[.31,.78],[.69,.78]],
      10:[[.31,.22],[.69,.22],[.5,.31],[.31,.41],[.69,.41],[.31,.59],[.69,.59],[.5,.69],[.31,.78],[.69,.78]]};
    ctx.font=`${count===1?148:73}px Georgia, serif`;
    for(const [x,y] of layouts[count]){ctx.save();ctx.translate(x*384,y*576);if(y>.5)ctx.rotate(Math.PI);ctx.fillText(suit.symbol,0,0);ctx.restore();}
  }
  return canvas;
}

export function createLocalCards(T,{synchronized=false}={}){
  const round=createPracticeRound(),group=new T.Group();group.name='local-practice-cards';
  const width=.14,height=.21,depth=.0015,radius=.008;
  const shape=new T.Shape();
  shape.moveTo(-width/2+radius,-height/2);shape.lineTo(width/2-radius,-height/2);
  shape.quadraticCurveTo(width/2,-height/2,width/2,-height/2+radius);shape.lineTo(width/2,height/2-radius);
  shape.quadraticCurveTo(width/2,height/2,width/2-radius,height/2);shape.lineTo(-width/2+radius,height/2);
  shape.quadraticCurveTo(-width/2,height/2,-width/2,height/2-radius);shape.lineTo(-width/2,-height/2+radius);
  shape.quadraticCurveTo(-width/2,-height/2,-width/2+radius,-height/2);
  const faceGeometry=new T.ShapeGeometry(shape,5),bodyGeometry=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:5});
  const positions=faceGeometry.getAttribute('position'),uv=faceGeometry.getAttribute('uv');
  for(let i=0;i<positions.count;i++)uv.setXY(i,positions.getX(i)/width+.5,positions.getY(i)/height+.5);
  const bodyMaterial=new T.MeshStandardMaterial({color:0xe6e0cf,roughness:.9});
  const maps=new Map(),materials=new Map(),flatMaterials=new Map(),visuals=[],cues=[];
  let time=0,tableModel='3d',disposed=false,area=4;
  function material(card,flat=false){
    const key=card?card.label:'back',cache=flat?flatMaterials:materials;
    if(!maps.has(key)){const map=new T.CanvasTexture(cardCanvas(card));map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;maps.set(key,map);}
    if(!cache.has(key))cache.set(key,flat?new T.MeshBasicMaterial({map:maps.get(key),side:T.DoubleSide}):new T.MeshStandardMaterial({map:maps.get(key),roughness:.82,metalness:0,envMapIntensity:.15}));
    return cache.get(key);
  }
  const shadowCanvas=document.createElement('canvas');shadowCanvas.width=128;shadowCanvas.height=192;
  const ctx=shadowCanvas.getContext('2d'),gradient=ctx.createRadialGradient(64,96,12,64,96,100);
  gradient.addColorStop(0,'rgba(0,0,0,.55)');gradient.addColorStop(.6,'rgba(0,0,0,.28)');gradient.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=gradient;ctx.fillRect(0,0,128,192);
  const shadowMap=new T.CanvasTexture(shadowCanvas),shadowGeometry=new T.PlaneGeometry(width*1.35,height*1.3);
  const shadowMaterial=new T.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false,opacity:.55,side:T.DoubleSide});
  const eye=new T.Vector3(0,1.48,2.98),planeCenter=new T.Vector3(0,.64,.14),normal=new T.Vector3(0,Math.sin(.28),Math.cos(.28));
  const numerator=normal.dot(planeCenter.clone().sub(eye)),point=new T.Vector3(),ray=new T.Vector3();
  function projectGeometry(target,source,matrix,offset){
    const src=source.getAttribute('position'),dst=target.getAttribute('position');
    for(let i=0;i<src.count;i++){
      point.fromBufferAttribute(src,i).applyMatrix4(matrix);ray.copy(point).sub(eye);
      point.copy(eye).addScaledVector(ray,numerator/normal.dot(ray)).addScaledVector(normal,offset);
      dst.setXYZ(i,point.x,point.y,point.z);
    }
    dst.needsUpdate=true;target.computeBoundingSphere();
  }
  function addCard(card,owner,index,hidden,start){
    const model=new T.Group(),body=new T.Mesh(bodyGeometry,bodyMaterial),front=new T.Mesh(faceGeometry,material(card)),back=new T.Mesh(faceGeometry,material(null));
    front.position.z=depth+.0001;back.rotation.y=Math.PI;back.position.z=-.0001;
    model.add(body,front,back);body.castShadow=true;front.receiveShadow=true;
    const shadow=new T.Mesh(shadowGeometry,shadowMaterial),flat=new T.Mesh(faceGeometry.clone(),material(card,true)),flatShadow=new T.Mesh(shadowGeometry.clone(),shadowMaterial);
    flat.frustumCulled=false;flatShadow.frustumCulled=false;shadow.rotation.x=-Math.PI/2;flat.renderOrder=12+index;flatShadow.renderOrder=10;
    group.add(model,shadow,flat,flatShadow);
    const item={card,owner,index,model,shadow,flat,flatShadow,start,hidden,flip:hidden?Math.PI:0,flipFrom:hidden?Math.PI:0,flipStarted:null,
      progress:-1,origins:null,revealQueued:false};
    visuals.push(item);return item;
  }
  function sync(){
    const cards=round.cards;
    // Preserve dealing order: player, dealer, player, dealer; new hits follow.
    const order=[];for(let i=0;i<Math.max(cards.player.length,cards.dealer.length);i++)for(const owner of ['player','dealer'])if(cards[owner][i])order.push({card:cards[owner][i],owner,index:i});
    let added=0;const newItems=[];
    for(const entry of order){
      const hidden=entry.owner==='dealer'&&entry.index===1&&(synchronized||round.state.phase==='player');
      const existing=visuals.find(item=>item.card.label===entry.card.label);
      if(!existing)newItems.push(addCard(entry.card,entry.owner,entry.index,hidden,time+added++*.14));
      else if(!synchronized&&existing.hidden&&!hidden){existing.hidden=false;existing.flipFrom=existing.flip;existing.flipStarted=Math.max(time,existing.start+.5);}
    }
    if(synchronized){
      const deal=item=>({type:'deal',owner:item.owner,index:item.index});
      // A hit reaches the player before the hole turns; dealer draws follow it.
      cues.push(...newItems.filter(item=>item.owner!=='dealer'||item.index<2).map(deal));
      const hole=visuals.find(item=>item.owner==='dealer'&&item.index===1);
      if(round.state.phase==='done'&&hole&&!hole.revealQueued){
        hole.revealQueued=true;cues.push({type:'reveal',owner:'dealer',index:1});
      }
      cues.push(...newItems.filter(item=>item.owner==='dealer'&&item.index>=2).map(deal));
    }
    group.visible=visuals.length>0;update({time,tableModel});return state();
  }
  function state(){
    const snapshot=round.state;
    if(!synchronized)return snapshot;
    const visibleCards=owner=>visuals.filter(item=>item.owner===owner&&item.progress>=0)
      .map(item=>item.hidden?{hidden:true}:{...item.card});
    const playerCards=visibleCards('player'),dealerCards=visibleCards('dealer');
    return {...snapshot,playerCards,dealerCards,playerTotal:handValue(playerCards).total,dealerTotal:handValue(dealerCards).total};
  }
  function removeVisuals(){
    for(const item of visuals){group.remove(item.model,item.shadow,item.flat,item.flatShadow);item.flat.geometry.dispose();item.flatShadow.geometry.dispose();}
    visuals.length=0;cues.length=0;group.visible=false;
  }
  function present(cue,{progress,origins}={}){
    if(disposed||!synchronized||!Number.isFinite(progress))return state();
    const item=visuals.find(candidate=>candidate.owner===cue?.owner&&candidate.index===cue?.index);
    if(!item)return state();
    if(cue.type==='deal'){
      item.progress=progress;
      if(origins)item.origins=origins;
    }else if(cue.type==='reveal'&&item.owner==='dealer'&&item.index===1){
      const amount=Math.max(0,Math.min(1,progress));
      item.flip=Math.PI*(1-amount*amount*(3-2*amount));item.hidden=amount<1;
    }else return state();
    update();return state();
  }
  function update({time:nextTime=time,tableModel:nextModel=tableModel}={}){
    if(disposed)return false;
    if(!synchronized&&Number.isFinite(nextTime)){
      if(nextTime<time)for(const item of visuals){item.start+=nextTime-time;if(item.flipStarted!==null)item.flipStarted+=nextTime-time;}
      time=nextTime;
    }
    tableModel=nextModel;let moving=false;
    for(const item of visuals){
      const progress=Math.max(0,Math.min(1,synchronized?item.progress:(time-item.start)/.5)),ease=1-(1-progress)**3;
      const flipProgress=item.flipStarted===null?0:Math.max(0,Math.min(1,(time-item.flipStarted)/.44));
      if(item.flipStarted!==null)item.flip=item.flipFrom*(1-flipProgress*flipProgress*(3-2*flipProgress));
      const player=item.owner==='player';
      const x=synchronized&&player?(area-4)*.28-.08+Math.min(item.index,8)*.047:-.15+item.index*.078;
      const z=(player?(synchronized?.35-Math.abs(area-4)*.055:.48):-.10)+item.index*.005;
      const origin=synchronized?item.origins?.[tableModel]:null;
      const ox=origin?.x??0,oy=origin?.y??.93,oz=origin?.z??-.3;
      const top=synchronized?.818:.856;
      item.model.position.set(ox+(x-ox)*ease,oy+(top+item.index*.0018-oy)*ease+Math.sin(progress*Math.PI)*(synchronized?.018:.13),oz+(z-oz)*ease);
      item.model.rotation.set(-Math.PI/2,item.flip,(item.index-.5)*-.055+(1-ease)*.4);
      item.model.position.y+=Math.sin(item.flip)*height*.48;
      const visible=synchronized?item.progress>=0:time>=item.start,png=tableModel==='png';item.model.visible=visible&&!png;item.flat.visible=visible&&png;
      item.shadow.position.set(item.model.position.x,(synchronized?.812:.853)+item.index*.0004,item.model.position.z);item.shadow.rotation.z=(item.index-.5)*-.055;
      item.shadow.visible=visible&&!png;item.flatShadow.visible=visible&&png;
      if(png){
        item.model.updateMatrix();item.shadow.updateMatrix();
        item.flat.material=material(Math.cos(item.flip)>=0?item.card:null,true);
        projectGeometry(item.flat.geometry,faceGeometry,item.model.matrix,.007+item.index*.0008);
        projectGeometry(item.flatShadow.geometry,shadowGeometry,item.shadow.matrix,.004+item.index*.0002);
      }
      moving||=!synchronized&&(progress<1||(item.flipStarted!==null&&flipProgress<1));
    }
    return moving;
  }
  group.visible=false;
  return {
    group,
    newRound(){if(disposed)return state();removeVisuals();round.newRound();return sync();},
    hit(){if(disposed)return state();round.hit();return sync();},
    stand(){if(disposed)return state();round.stand();return sync();},
    clear(){removeVisuals();return round.clear();},
    update,present,
    setArea(value){if(Number.isInteger(value)&&value>=1&&value<=7)area=value;},
    takeCues(){return cues.splice(0);},
    get state(){return state();},
    dispose(){if(disposed)return;removeVisuals();round.clear();disposed=true;group.removeFromParent();for(const geometry of [faceGeometry,bodyGeometry,shadowGeometry])geometry.dispose();for(const mat of [...materials.values(),...flatMaterials.values(),bodyMaterial,shadowMaterial])mat.dispose();for(const map of [...maps.values(),shadowMap])map.dispose();},
  };
}
