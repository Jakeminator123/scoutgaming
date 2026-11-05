import {PAN_DRAG_THRESHOLD_PX} from '../../../packages/presentation/runtime/background-pan.mjs';
// Clickable background zones in the game, like Palma Lounge 08's lamp and chair: one invisible button per effect
// the player may switch on and off (trigger toggle) or play once (once), over its zone. The composition places
// them through the same background rect as the picture, so they follow Panorering. They sit under the game's
// overlay (z-order in styles.css). The film draws dealer and table in the same canvas above the background, so
// `uncovered(clientX, clientY)` decides whether the background itself shows where a pointer clicks: a click on
// the dealer or the table graphic is not a zone's. A press that moves PAN_DRAG_THRESHOLD_PX or more is a drag,
// not a click, and with prefers-reduced-motion a click still works. Nothing here touches cards, bets or speech.
const px=value=>Math.round(value*100)/100+'px';

/** player: createBackgroundExperience's zones() and trigger(id). onTrigger(effectId) after an accepted click. */
export function mountBackgroundZones(document,host,player,{onTrigger=()=>{},uncovered=()=>true}={}) {
  const buttons=new Map();let closed=false;
  function create(zone){
    const node=document.createElement('button'),row={node,down:null,zone,placed:''};
    node.type='button';node.className='background-zone';node.dataset.backgroundZone=zone.effectId;node.hidden=true;
    node.addEventListener('pointerdown',event=>{row.down={x:event.clientX,y:event.clientY};});
    node.addEventListener('click',event=>{
      const down=row.down;row.down=null;
      // A keyboard click has no press; a press that travelled is the drag that panned the picture.
      if(closed||down&&Math.hypot(event.clientX-down.x,event.clientY-down.y)>=PAN_DRAG_THRESHOLD_PX)return;
      if(down&&!uncovered(event.clientX,event.clientY))return;
      if(player.trigger(row.zone.effectId))onTrigger(row.zone.effectId);
    });
    host.append(node);buttons.set(zone.effectId,row);return row;
  }
  return {
    /** visible: the zones apply now. place(fractions): the zone's client rect [x, y, width, height] in the host, or null. */
    update(visible,place){
      if(closed)return;
      const shown=new Set();
      for(const zone of visible?player.zones():[]){
        const rect=place(zone.rect);if(!rect)continue;
        const row=buttons.get(zone.effectId)??create(zone);row.zone=zone;shown.add(zone.effectId);
        const placed=rect.map(px).join(' ');
        if(placed!==row.placed){row.placed=placed;Object.assign(row.node.style,{left:px(rect[0]),top:px(rect[1]),width:px(rect[2]),height:px(rect[3])});}
        row.node.setAttribute('aria-label',zone.mode==='toggle'?zone.label:'Prova: '+zone.label);
        if(zone.mode==='toggle')row.node.setAttribute('aria-pressed',String(zone.on));else row.node.removeAttribute('aria-pressed');
        row.node.hidden=false;
      }
      for(const [id,row] of buttons)if(!shown.has(id)){row.node.hidden=true;row.down=null;}
    },
    close(){if(closed)return;closed=true;for(const row of buttons.values())row.node.remove();buttons.clear();},
  };
}
