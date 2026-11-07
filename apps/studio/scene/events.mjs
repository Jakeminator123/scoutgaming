// Händelsekatalogen från Palma Lounge (source/packages/presentation/runtime/lounge-events.mjs,
// slutversion 08). Id:n sparas i scenfiler; håll dem stabila när grafiken ändras.
export const LOUNGE_EVENTS = Object.freeze([
  {id:'guest-arrives',label:'En gäst anländer',family:'guest',durationMs:6400,kind:'person',direction:1},
  {id:'guest-leaves',label:'En gäst går hem',family:'guest',durationMs:6000,kind:'person',direction:-1},
  {id:'hat-at-the-door',label:'En hatt i dörren',family:'guest',durationMs:7200,kind:'person',direction:1,hat:true},
  {id:'coat-passes',label:'En lång rock passerar',family:'guest',durationMs:6800,kind:'person',direction:-1,scale:1.14,coat:true},
  {id:'guest-looks-in',label:'En gäst tittar in',family:'guest',durationMs:7600,kind:'person',direction:1,peek:true},
  {id:'server-with-tray',label:'Servitören bär en bricka',family:'staff',durationMs:6500,kind:'person',direction:-1,carry:'tray'},
  {id:'porter-with-case',label:'Portiern bär en väska',family:'staff',durationMs:6800,kind:'person',direction:1,carry:'case',hat:true},
  {id:'host-greets',label:'Värden hälsar välkommen',family:'staff',durationMs:7500,kind:'person',direction:-1,wave:true,peek:true},
  {id:'musician-passes',label:'Musikern går förbi',family:'staff',durationMs:7000,kind:'person',direction:1,carry:'instrument'},
  {id:'distant-guest',label:'En gäst längre bort',family:'guest',durationMs:6200,kind:'person',direction:-1,scale:0.76},
  {id:'two-friends',label:'Två vänner passerar',family:'guest',durationMs:8000,kind:'person',direction:1,count:2},
  {id:'reader-passes',label:'En gäst med en bok',family:'guest',durationMs:6400,kind:'person',direction:-1,carry:'book'},
  {id:'lamp-softens',label:'Lampan får ett mjukare sken',family:'light',durationMs:6000,kind:'lamp',depth:0.45},
  {id:'lamp-rests',label:'Lampan slocknar en kort stund',family:'light',durationMs:7000,kind:'lamp',depth:1},
  {id:'window-warmth',label:'Varmt ljus utanför',family:'window',durationMs:7500,kind:'window',tone:'warm'},
  {id:'moonlight',label:'Månsken över golvet',family:'window',durationMs:8000,kind:'window',tone:'cool'},
  {id:'left-curtain',label:'Vänster gardin rör sig',family:'curtain',durationMs:6500,kind:'curtain',direction:1},
  {id:'right-curtain',label:'Höger gardin rör sig',family:'curtain',durationMs:6500,kind:'curtain',direction:-1},
  {id:'welcome-sign',label:'Välkomstskylten lyser',family:'sign',durationMs:6000,kind:'sign',text:'VÄLKOMMEN'},
  {id:'evening-sign',label:'En stilla kväll',family:'sign',durationMs:7000,kind:'sign',text:'EN STILLA KVÄLL'},
  {id:'jukebox-glow',label:'Jukeboxens bärnstenssken',family:'jukebox',durationMs:6000,kind:'jukebox'},
  {id:'record-turns',label:'En skiva snurrar',family:'jukebox',durationMs:6500,kind:'record'},
  {id:'clock-hand',label:'Klockans visare flyttar sig',family:'clock',durationMs:4500,kind:'clock'},
  {id:'palm-sways',label:'Palmbladen vajar',family:'plant',durationMs:7000,kind:'plant'},
  {id:'dust-in-light',label:'Dammkorn i lampskenet',family:'atmosphere',durationMs:8000,kind:'dust'},
].map(event=>Object.freeze(event)));

export const EVENT_IDS = Object.freeze(LOUNGE_EVENTS.map(event => event.id));
const byId = new Map(LOUNGE_EVENTS.map(event => [event.id, event]));
export const eventById = id => byId.get(id) ?? null;

/** Pauser mellan händelser per tempo (Palma: lugnt 35–70 s, normalt 20–45 s, demo 2 s). */
export const PACE_GAPS = Object.freeze({ calm: [35000, 70000], normal: [20000, 45000], demo: [2000, 2000] });

export function cleanEventIds(values) {
  return Array.isArray(values) ? [...new Set(values.filter(id => byId.has(id)))] : [];
}

/** Palmas påse (lounge-event-policy.mjs): varje vald händelse får sin tur innan påsen fylls igen,
 * och en annan familj vinner när det går. `random` gör dragningen deterministisk. */
export function nextAmbientEvent(allowed, remaining = [], lastId = '', random = Math.random) {
  const selected = cleanEventIds(allowed), allow = new Set(selected);
  let bag = cleanEventIds(remaining).filter(id => allow.has(id));
  if (!bag.length) {
    bag = [...selected];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.max(0, Math.min(.999999, random())) * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  const family = byId.get(lastId)?.family;
  let index = bag.findIndex(id => id !== lastId && byId.get(id)?.family !== family);
  if (index < 0) index = bag.findIndex(id => id !== lastId);
  if (index < 0) index = 0;
  const [id] = bag.splice(index, 1);
  return { id: id ?? null, remaining: bag };
}
