// Poserna låses med nyckelbilder i par (Empa 2026-11-07, scoutgaming-recovery/2026-11-07/ny-dealer/empa/nyckelbild-prov/README.md).
// aleph2 (POST /v1/video_to_video) låser bara de rutor som har en nyckelbild. Med bara rutan 0 låst hamnar varje klipp som
// slutar mitt i ett block i blockets egen, smalare VILA. En enda nyckelbild på sista rutan låser bara den, och hoppet flyttas
// in i klippets sista ruta (bildskillnad 5,8 mot föregående). VILA både cirka 0,3 s före gränsen och på gränsen gav en mjuk
// övergång: de sista fem rutorna höll VILA, och ingen ruta i klippet hade en bildskillnad över 6.
//
// Gränserna räknas vid körning ur bankens plan.json (inget i Blob skrivs om): varje segments första och sista ruta med sin
// pose. Runways regler från proven:
//   - en nyckelbilds tid får vara högst källans längd i hela sekunder nedåt (HTTP 400 "Keyframe timestamp must be at most 2
//     (the duration of the input video)" för en källa på 2,125 s),
//   - flera nyckelbilder går (tre prövade).
// En gräns bortom den tiden (Standard 2:s givblock på 87 rutor = 3,625 s har sin VILA i ruta 86 = 3,58 s) nås bara om källan
// förlängs till nästa hela sekund. Förlängningen är källans sista ruta upprepad (stilla i posen), och svaret skärs tillbaka
// till källans rutantal; den kostar den påbörjade sekunden (aleph2 28 credits/s).
// Paret läggs PAR[pose] rutor före gränsen (VILA 6 = 0,25 s). Källan står i VILA i 2–7 rutor före en VILA-gräns i båda
// bankerna (mätt mot bankens VILA.png, IoU ≥ 0,95), så nyckelbilden före ligger upp till 4 rutor före källans egen VILA; i
// provet låg den 4 rutor före och rörelsen trycktes ihop utan hopp (största bildskillnaden 4,5). REDO får bara gränsen
// (handen vid skon är en rörelse som fortsätter, inte en vila att hålla); paret går att slå på per pose.
import { kallaForNyckelbild } from '../../../../../packages/studio-registry/server/snabb-omgor.mjs';

/** Rutor före gränsen för paret per pose (0 = bara gränsen). */
export const NYCKELBILD_PAR = Object.freeze({ VILA: 6, REDO: 0 });
/** Bankernas bildtakt. */
export const FPS = 24;
/**
 * Runway tar högst fem nyckelbilder per aleph2-anrop (HTTP 400 "Too big: expected array to have <=5 items"; Mauds
 * block_01, block_09 och block_10 2026-11-07, som fick 10, 7 och 6). Listan beskärs i nyckelbilder(): två gränser med samma
 * pose inom NYCKELBILD_SAMMA rutor (ett segments sista ruta och nästa segments första) är en nyckelbild, sedan tas
 * "före"-bilderna bort med den tidigaste först, sedan inre gränser med den tidigaste först. Rutan 0 och sista gränsen
 * behålls alltid; det som togs bort står i svarets `beskurna` och i journalen.
 */
export const RUNWAY_NYCKELBILDER_MAX = 5;
/** Två gränser med samma pose högst så här många rutor isär räknas som en (segmentskarvar: 86/87, 62/63, 38/39). */
export const NYCKELBILD_SAMMA = 2;

const POSER = /VILA|REDO/g;
/** Segmentets start- och slutpose (plan.json poses som text, lista eller {start, end}). */
export function segmentPoser(seg) {
  const p = seg?.poses;
  const ord = Array.isArray(p) ? p.map(String) : p && typeof p === 'object' ? [p.start ?? p.from, p.end ?? p.to].map(String) : typeof p === 'string' ? [p] : [];
  const hit = ord.join(' ').toUpperCase().match(POSER) ?? [];
  return hit.length ? [hit[0], hit[hit.length - 1]] : [null, null];
}

/**
 * Posgränserna i ett block ur plan.json: varje segments första och sista ruta med sin pose (också vilopartier med write
 * false: källan står där i posen). Sorterade, en per ruta. [{ruta, pose}]
 */
export function posgranser(block) {
  const per = new Map();
  for (const seg of block?.segments ?? []) {
    const [start, slut] = segmentPoser(seg);
    if (start && Number.isInteger(seg.startFrame)) per.set(seg.startFrame, start);
    if (slut && Number.isInteger(seg.endFrameExclusive)) per.set(seg.endFrameExclusive - 1, slut);
  }
  return [...per].sort((a, b) => a[0] - b[0]).map(([ruta, pose]) => ({ ruta, pose }));
}

/**
 * Nyckelbilderna för en källa ur ett block: rutorna fran … till (klippet; förval hela blocket) i en källa på `kallaRutor`
 * rutor som börjar i `fran` (omgörningens källa kan vara längre än klippet). Rutan 0 får startposens bild (`start`, förval
 * gränsens pose), varje posgräns i klippet sin pose (bilder[pose]; en pose utan bild hoppas över) och en VILA-gräns dessutom
 * en nyckelbild PAR[pose] rutor före, inom klippet och efter föregående gräns. Svarar { keyframes: [{ruta, sekunder, pose,
 * bild, roll: start | gräns | före}], padRutor (rutor som källan förlängs med, så att sista nyckelbilden ryms i hela
 * sekunder; 0 utan förlängning), kallaRutor (efter förlängningen), utelamnade: [ruta] (när padda är false) }.
 */
export function nyckelbilder({ block, fran = 0, till = (block?.frames ?? 1) - 1, kallaRutor = till - fran + 1, bilder = {}, start = null, startBild = null, par = NYCKELBILD_PAR, fps = FPS, padda = true, max = RUNWAY_NYCKELBILDER_MAX, samma = NYCKELBILD_SAMMA }) {
  const granser = posgranser(block).filter(g => g.ruta >= fran && g.ruta <= till).map(g => ({ ...g, ruta: g.ruta - fran }));
  // Startposen: den angivna, annars gränsen i ruta 0, annars (en egen startbild utan gräns där) VILA. Rutan 0 får alltid
  // sin bild när en finns: den bär dealerns identitet i anropet.
  const startPose = start ?? granser.find(g => g.ruta === 0)?.pose ?? (startBild ? 'VILA' : granser[0]?.pose ?? null);
  const ut = new Map();
  const lagg = (ruta, pose, roll, bild = bilder[pose], egen = false) => { if (bild && !ut.has(ruta)) ut.set(ruta, { ruta, pose, bild, roll, ...(egen ? { egen: true } : {}) }); };
  // Rutan 0: startposens bild, eller en egen (Dealer Factorys referensbild för ett helt block; egen: true).
  if (startPose) lagg(0, startPose, 'start', startBild ?? bilder[startPose], Boolean(startBild));
  granser.forEach((g, i) => {
    if (g.ruta === 0) return;
    const fore = par[g.pose] ?? 0, forra = i > 0 ? granser[i - 1].ruta : 0;
    if (fore > 0 && g.ruta - fore > forra) lagg(g.ruta - fore, g.pose, 'före');
    lagg(g.ruta, g.pose, 'gräns');
  });
  let keyframes = [...ut.values()].sort((a, b) => a.ruta - b.ruta);
  const { kvar, beskurna } = beskar(keyframes, { max, samma });
  keyframes = kvar;
  // Runway: tiden högst källans längd i hela sekunder nedåt. Förläng källan till nästa hela sekund när sista nyckelbilden
  // annars inte ryms; utan förlängning utelämnas de nyckelbilder som inte ryms.
  const sista = keyframes.length ? keyframes[keyframes.length - 1].ruta : 0;
  let padRutor = 0, utelamnade = [];
  if (sista / fps > Math.floor(kallaRutor / fps)) {
    if (padda) padRutor = kallaForNyckelbild(sista, kallaRutor, fps) - kallaRutor;
    else { utelamnade = keyframes.filter(k => k.ruta / fps > Math.floor(kallaRutor / fps)).map(k => k.ruta); keyframes = keyframes.filter(k => !utelamnade.includes(k.ruta)); }
  }
  return { keyframes: keyframes.map(k => ({ ...k, sekunder: Math.round(k.ruta / fps * 10000) / 10000 })), padRutor: Math.max(0, padRutor), kallaRutor: kallaRutor + Math.max(0, padRutor), utelamnade, beskurna };
}

/**
 * Beskär nyckelbilderna till Runways tak (RUNWAY_NYCKELBILDER_MAX): (1) två gränser med samma pose inom `samma` rutor blir
 * en (den senare tas bort), (2) "före"-bilder tas bort med den tidigaste först, (3) inre gränser tas bort med den tidigaste
 * först. Rutan 0 (dealerns identitet) och sista gränsen (klippets slutpose) behålls alltid. Ren funktion över en sorterad
 * lista [{ruta, pose, roll, …}]; svarar { kvar, beskurna }.
 */
export function beskar(keyframes, { max = RUNWAY_NYCKELBILDER_MAX, samma = NYCKELBILD_SAMMA } = {}) {
  const beskurna = [];
  const ta = (lista, k, orsak) => { beskurna.push({ ruta: k.ruta, pose: k.pose, roll: k.roll, orsak }); return lista.filter(x => x !== k); };
  let kvar = [...keyframes];
  // (1) Segmentskarvar: samma pose på två rutor intill varandra.
  for (let i = 1; i < kvar.length; i++) {
    const a = kvar[i - 1], b = kvar[i];
    if (a.pose === b.pose && a.roll === 'gräns' && b.roll === 'gräns' && b.ruta - a.ruta <= samma) { kvar = ta(kvar, b, 'samma pose som gränsen intill'); i--; }
  }
  const sistaRuta = () => kvar[kvar.length - 1]?.ruta;
  // (2) "före"-bilderna, den tidigaste först.
  while (kvar.length > max) {
    const fore = kvar.find(k => k.roll === 'före');
    if (!fore) break;
    kvar = ta(kvar, fore, `Runways tak ${max} nyckelbilder`);
  }
  // (3) Inre gränser, den tidigaste först; aldrig rutan 0, aldrig den sista.
  while (kvar.length > max) {
    const inre = kvar.find(k => k.ruta !== 0 && k.ruta !== sistaRuta());
    if (!inre) break;
    kvar = ta(kvar, inre, `Runways tak ${max} nyckelbilder`);
  }
  return { kvar, beskurna };
}

/**
 * Planen för Dealer Factorys block (cli.py generate --keyframes): per block i bankens plan.json { padRutor, kallaRutor,
 * keyframes: [{ruta, sekunder, pose, roll}] }, och bilder (pose → bild; "referensbild" = fabrikens dealer_keyframe.png).
 * Steget dealer ger REDO-blocket (block_01) bara { VILA: 'referensbild' } och övriga block dealerns ankarbilder
 * { VILA: ankare/<namn>_vila.png, REDO: ankare/<namn>_redo.png } (ankare.mjs), som tas ur REDO-blocket.
 */
export function blockNyckelbilder(bankPlan, bilder, { par = NYCKELBILD_PAR, padda = true, fps = bankPlan?.fps ?? FPS } = {}) {
  const block = {};
  for (const b of bankPlan?.blocks ?? []) {
    const nb = nyckelbilder({ block: b, bilder, par, padda, fps });
    block[b.block] = { padRutor: nb.padRutor, kallaRutor: nb.kallaRutor, keyframes: nb.keyframes.map(({ ruta, sekunder, pose, roll }) => ({ ruta, sekunder, pose, roll })) };
  }
  return { schema: 'snabb-nyckelbilder/1', bankId: bankPlan?.bankId ?? null, bilder, par, block };
}

/** Nyckelbilderna i ord för journalen: "VILA 0 s, REDO 1 s, VILA 3,333 s + 3,583 s (källan förlängd 9 rutor)". */
export function nyckelbildText({ keyframes, padRutor, beskurna = [] }) {
  const s = v => String(v).replace('.', ',');
  const bort = beskurna.filter(b => b.orsak?.startsWith('Runways tak'));
  return `${keyframes.map(k => `${k.pose} ${s(k.sekunder)} s`).join(', ')}${padRutor ? ` (källan förlängd ${padRutor} rutor till hela sekunder)` : ''}${bort.length ? ` (${bort.length} nyckelbilder utelämnade för Runways tak ${RUNWAY_NYCKELBILDER_MAX}: ${bort.map(b => `${b.pose} ruta ${b.ruta}`).join(', ')})` : ''}`;
}

/** Källans rutor efter förlängningen i sekunder (det aleph2 debiterar). */
export const kallaSekunder = ({ kallaRutor }, fps = FPS) => kallaRutor / fps;
