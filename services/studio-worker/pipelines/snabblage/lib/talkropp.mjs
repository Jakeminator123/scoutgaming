// Tal-kroppen (Jakob 2026-11-07): dealerns underlag för de bakade talklippen. Dealer Factory bakar replikerna med talbas
// `talkropp` (VILA-rutan, fram och tillbaka över tal-kroppen, VILA-rutan; runpod_bake.py) och MuseTalk
// (services/moving-gpu-worker) lägger munnen på tal-kroppens rutor. Läpparna ska vara stängda och avslappnade: en mun som
// rör sig i underlaget krockar med MuseTalks mask (ledarens beslut).
//
//   generering  wan3 auto_1080p, 10 s, utan ljud, första = sista ruta = VILA, som gesten; två kandidater à 200 credits
//   urval       samma som gesten (siluett-IoU ≥ 0,94 mot VILA i första och sista rutan, golvet ≤ 0,5 %, klippkontrollen),
//               bland godkända minst rörelse (luma mot ruta 0) i munregionen. Klarar ingen kraven levereras ingen tal-kropp.
//   utdata      vila/<namn>_vila_talkropp_01.mp4 (1080×1920, 24 fps, 240 rutor, -bf 0, utan ljud) + V3-manifest, och en
//               rad i vila.json med use "manual": klippkartan tar varje vila/-klipp som en vilovariant, och importen
//               registrerar det med eget video-id och binder det i vilopolicyn som manuell variant. En manuell variant
//               spelas aldrig av sig själv (packages/presentation/runtime/idle-policy.mjs, andel 0), så tal-kroppen syns
//               bara i de bakade talklippen.
//
// Tal-kroppen är frivillig för dealern: utan den blir dealern klar ändå (talfacken har den tysta gesten), och
// talkedjan (services/studio-worker/tools/tal-korare.mjs) stannar med en läsbar rad i stället för att baka.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { dealerklipp, rorelse } from './matning.mjs';
import { felText, planeraJobb } from './jobb.mjs';
import { wan3 } from './kostnad.mjs';
import { kontrolleraKlipp } from './klippkontroll.mjs';
import { skrivV3 } from './v3.mjs';
import { copyInto, layout, sha256File } from './util.mjs';

// Längden står i den delade tabellen, som Admins pris för en omgjord tal-kropp också räknar med.
export { OMGOR_TALKROPP_SEKUNDER as TALKROPP_SEKUNDER } from '../../../../../packages/studio-registry/server/snabb-omgor.mjs';
import { OMGOR_TALKROPP_SEKUNDER as TALKROPP_SEKUNDER } from '../../../../../packages/studio-registry/server/snabb-omgor.mjs';
export const TALKROPP_RUTOR = 240;
export const TALKROPP_JOBB = /^dealer-talkropp-[a-z]$/;
export const talkroppFil = n => `${n}_vila_talkropp_01.mp4`;
/** Raden i vila.json: manuell variant (spelas aldrig automatiskt), högst 80 tecken. */
export const TALKROPP_VILA = Object.freeze({ use: 'manual', description: 'Tal-kropp: underlag för bakat tal (spelas inte av sig själv)' });
export const TALKROPP_PROMPT = 'the dealer sits calmly with both hands resting on the table edge and looks straight into the camera, '
  + 'with small natural movements of the head and shoulders and one slow relaxed exhale; the lips stay closed and relaxed '
  + 'the whole time, no talking, no mouth movement, no smile change, no gestures, the hands stay on the table edge, '
  + 'locked camera, plain bright green background';
export const TALKROPP_REGEL = 'IoU ≥ 0,94 mot VILA i första och sista rutan, golv ≤ 0,5 %, klippkontrollen; minst rörelse (luma) i munregionen vinner. '
  + 'Klarar ingen kraven levereras ingen tal-kropp (dealern blir klar ändå).';

/** Planens jobb (planera.mjs): wan3 10 s per kandidat. */
export const talkroppJobb = bokst => bokst.map(c => ({ id: `dealer-talkropp-${c}`, credits: wan3(TALKROPP_SEKUNDER) }));

/**
 * Planerar kandidaterna (gratis, idempotent): wan3 auto_1080p, 10 s, utan ljud, första = sista ruta = VILA. prefix är
 * jobbens id utan kandidaten (omgörningen: omgor<nr>-talkropp).
 */
export async function planeraTalkropp(ctx, { vila, bokst, prefix = 'dealer-talkropp' }) {
  for (const c of bokst) {
    await planeraJobb(ctx, { id: `${prefix}-${c}`, steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: wan3(TALKROPP_SEKUNDER),
      text: `tal-kropp (underlag för bakat tal, läpparna stängda) kandidat ${c}`, refs: { vila },
      body: { model: 'wan3', promptText: TALKROPP_PROMPT, ratio: 'auto_1080p', duration: TALKROPP_SEKUNDER, audio: false,
        promptImage: [{ uri: { $ref: 'vila' }, position: 'first' }, { uri: { $ref: 'vila' }, position: 'last' }] } });
  }
}

/** Väljer bland godkända rader: minst rörelse i munregionen. Ren funktion (provas utan ffmpeg). */
export function valjTalkropp(rader) {
  const ok = rader.filter(r => r.status === 'done' && r.iouForsta >= 0.94 && r.iouSista >= 0.94 && r.golvMaxPct <= 0.5 && r.klippkontroll?.godkand);
  return [...ok].sort((a, b) => a.munLuma - b.munLuma || a.munSiluettPct - b.munSiluettPct)[0] ?? null;
}

/**
 * Skickar (om planerat), hämtar och mäter kandidaterna och levererar den bästa godkända. deps kommer från dealer.mjs:
 * till24 (wan3 → 24 fps), kor (skicka en gång och vänta in), gron (grön enhet på kandidaten), uppgiven (kandidat som
 * aldrig blir klar). Svarar med delstegets rad (05-dealer/delsteg.json talkropp); en redan levererad tal-kropp mäts inte om.
 * Omgörningen (dealer.mjs omgor) ger prefix (omgor<nr>-talkropp) och leverera: false: kandidaterna mäts även när en tal-kropp
 * finns, och svaret har den valda kandidatens fil (valdFil) i stället för att den kopieras in.
 */
export async function talkropp(ctx, { vila, ref = null, vilaY = null, kropp, bokst, till24, kor, gron, uppgiven, korrigera = null, prefix = 'dealer-talkropp', leverera = true }) {
  // ref: klippkontrollens referens (vilaReferens: VILA:s bordskant och skalans kroppar); vilaY ensam för äldre anropare.
  const referens = ref ?? { vila: vilaY, kroppar: [] };
  const L = layout(ctx), ut = join(L.dealer, 'vila', talkroppFil(ctx.namn));
  if (leverera && existsSync(ut)) return { status: 'klar', fil: `vila/${talkroppFil(ctx.namn)}`, sha256: sha256File(ut), regel: TALKROPP_REGEL };
  const mun = kropp.regioner.mun, crop = [mun[0], mun[1], mun[2] - mun[0], mun[3] - mun[1]];
  const rader = [];
  for (const c of bokst) {
    const j = await kor(ctx, `${prefix}-${c}`);
    if (j.status !== 'done') {
      const svar = felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : '');
      rader.push({ kandidat: c, status: j.status, ...(svar ? { svar } : {}), uppgiven: uppgiven(j) });
      continue;
    }
    const fil = await till24(ctx, j.output, join(L.dealerSteg, `${prefix === 'dealer-talkropp' ? 'talkropp' : prefix}-${c}.mp4`), { frames: TALKROPP_RUTOR });
    const gronRad = await gron(fil);
    // Korrigera före neka (klippkontroll.mjs korrigeraKlipp, via dealer.mjs): en glidande bordskant flyttas före mätningarna.
    const korr = korrigera ? await korrigera(fil) : null;
    const m = await dealerklipp(ctx, fil, vila, { regions: { mun } });
    const r = await rorelse(ctx, fil, { crop });
    const kk = korr?.kontroll ?? await kontrolleraKlipp(ctx, fil, referens);
    const { kontroll: _k, ...korrigering } = korr ?? {};
    rader.push({ kandidat: c, fil, status: 'done', rutor: m.frames, iouForsta: m.iouForstaVila, iouSista: m.iouSistaVila, golvMaxPct: m.golvMaxPct,
      munLuma: r.motion, munSiluettPct: m.siluettAndringPct.mun, klippkontroll: kk, ...(korr ? { korrigering } : {}), ...(gronRad ? { gronEnhet: gronRad } : {}) });
  }
  const vald = valjTalkropp(rader);
  if (!vald) {
    const klara = rader.filter(r => r.status === 'done').length;
    return { status: klara ? 'underkand' : 'saknas', rader, vald: null, regel: TALKROPP_REGEL, uppgiven: rader.length > 0 && rader.every(r => r.uppgiven) };
  }
  if (!leverera) return { status: 'klar', rader, vald: vald.kandidat, valdFil: vald.fil, regel: TALKROPP_REGEL };
  await copyInto(vald.fil, ut);
  await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
  return { status: 'klar', fil: `vila/${talkroppFil(ctx.namn)}`, sha256: sha256File(ut), rader, vald: vald.kandidat, regel: TALKROPP_REGEL };
}
