// Reglerna för Justera, utan webbläsare och utan docka. Mätningen på dockan är påhittad: här är utfallet det som spåret visar, om
// provet inte säger något annat. Den riktiga prövas i innehall/rigg.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Samre, Utfall } from '@scout/innehall-rigg/matjustering';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { frihet } from '@scout/innehall-rorelser/justera';
import { provaRorelse } from '@scout/innehall-rorelser/kontroll';
import { helGiv, kallkort, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import { justera as ord } from '../../../../texter/justera.ts';
import { angra, borjan, type Drag, farJusteras, forstaRutan, franSkarmen, type Historik, kanFlyttas, laggPa, narmastFria, nuet, type Tre } from '../justering.ts';
import type { Klipp } from '../karta.ts';
import { kartunderlag } from '../underlag.ts';

function fryst<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(fryst);
    Object.freeze(v);
  }
  return v;
}
const GIV = fryst(helGiv(kallkort('P4H1C1')));
const OVER = fryst(overlapp(kallkort('P4H1C1')));
const FRI = frihet(GIV, MATT);
/** Rutan där höger hand bär kortet, och rutan där den är på väg hem. */
const [BAR, HEM] = [33, 59];

const rutor = (r: Rorelse) => r.spar.frames;
const drag = (nr: number, flytt: Tre, mer: Partial<Drag> = {}): Drag => ({ del: 'hand', sida: 'R', tid: nr / 30, flytt, huvud: false, ...mer });
const blick = (nr: number, flytt: Tre, huvud = true): Drag => drag(nr, flytt, { del: 'blick', sida: null, huvud });
const langd = (v: readonly number[]): number => Math.hypot(...v);

/** Ett utfall per drag: så långt handen eller blickpunkten har kommit i spåret. */
const matSparet = (fore: Rorelse, efter: Rorelse): Utfall[] => {
  assert.ok(efter.gjordUr?.satt === 'justerad');
  return efter.gjordUr.andringar.map(({ del, sida, tid, flytt }, andring) => {
    const nr = Math.round(tid * 30);
    const [a, b] = [fore, efter].map((r) => (del === 'hand' ? rutor(r)[nr]![sida!].w : rutor(r)[nr]!.g)) as [number[], number[]];
    const blev = b.map((x, i) => x - a[i]!) as [number, number, number];
    const andel = Math.min(1, Math.max(0, blev.reduce((s, x, i) => s + x * flytt[i]!, 0) / langd(flytt) ** 2));
    return { andring, ruta: nr, begart: flytt, blev, andel, racker: andel >= 0.5, samre: [] };
  });
};
const gor = (historik: Historik, nytt: Drag, mat = matSparet, kalla = GIV) => laggPa(kalla, historik, nytt, mat);
const alla = (kalla: Rorelse, ...dragen: Drag[]): Historik => dragen.reduce((h, d) => gor(h, d, matSparet, kalla).historik, borjan(kalla));
const nara = (a: number, b: number, hogst: number, vad: string): void => assert.ok(Math.abs(a - b) <= hogst, `${vad}: ${a} mot ${b}`);

test('bara en rörelse som inte är bortvald går att justera: en film, ett hål och ett bortvalt klipp gör det inte', () => {
  const { rutor: kartan } = kartunderlag();
  const klippen = kartan.flatMap(({ vagar }) => vagar.flatMap(({ klipp }) => klipp));
  for (const klipp of klippen) assert.equal(farJusteras(klipp), klipp.val === 'bortvald' ? 'nej' : 'ja', klipp.id);
  const ett = klippen.find(({ val }) => val === 'forval')!;
  const svar = (mer: Partial<Klipp>) => farJusteras({ ...ett, ...mer });
  assert.deepEqual([svar({ val: 'variant' }), svar({ val: 'bortvald' }), svar({ metod: 'film' }), svar({ metod: 'film', val: 'bortvald' }), farJusteras(null)], ['ja', 'nej', 'film', 'nej', 'nej']);
});

test('armbågen finns varken i valen eller i orden', () => {
  for (const fil of ['../justering.ts', '../justerscen.ts', '../justera.tsx', '../justerlinje.tsx', '../../../../texter/justera.ts']) {
    assert.doesNotMatch(readFileSync(new URL(fil, import.meta.url), 'utf8'), /armb[åa]g/i, fil);
  }
});

test('ett drag på skärmen blir lika långt på skärmen', () => {
  const { kamera } = MATT;
  const punkt: Tre = [0.1, 0.05, -1.2];
  const fore = tillBild(punkt, kamera)!;
  // En punkt i kamerans egen bild, så långt bort som handen är.
  const meter = 0.001;
  const flyttad = (dx: number, dy: number) => tillBild(franSkarmen(dx, dy, meter).map((x, i) => x + punkt[i]!) as unknown as Tre, kamera)!;
  const hoger = flyttad(40, 0);
  const skala = (hoger.x - fore.x) / 40;
  assert.ok(skala > 0.5 && skala < 2, `${skala}`);
  for (const [dx, dy] of [[40, 0], [0, 40], [-25, 10], [0, -60]] as const) {
    const efter = flyttad(dx, dy);
    nara(efter.x - fore.x, dx * skala, 0.01, `${dx}, ${dy} i sidled`);
    nara(efter.y - fore.y, dy * skala, 0.01, `${dx}, ${dy} i höjd`);
  }
});

test('läget öppnas på en ruta där höger hand går att flytta, annars vänster, blicken och sist början', () => {
  assert.ok(kanFlyttas(FRI, 'R', forstaRutan(FRI)));
  const fast = FRI.R.map(() => 0);
  const ett = (nr: number) => fast.map((_, n) => (n === nr ? 1 : 0));
  assert.equal(forstaRutan({ R: fast, L: ett(7), blick: ett(9) }), 7);
  assert.equal(forstaRutan({ R: fast, L: fast, blick: ett(9) }), 9);
  assert.equal(forstaRutan({ R: fast, L: fast, blick: fast }), 0);
  assert.equal(forstaRutan({ R: fast.map((_, n) => (n === 3 || (n > 9 && n < 20) ? 1 : 0)), L: ett(1), blick: fast }), 15);
});

test('närmaste fria ruta hittas åt båda hållen, och en del som är låst i hela rörelsen har ingen', () => {
  const fri = { R: [0, 1, 0, 0, 0, 1, 1, 0], L: [0, 0.8, 0.98, 0.8, 0, 0, 0, 0], blick: [0, 0, 1, 0, 0, 0, 0, 0] };
  assert.deepEqual([0, 2, 4, 6, 7].map((nr) => narmastFria(fri, 'R', nr)), [1, 1, 5, 6, 6]);
  assert.deepEqual([narmastFria(fri, 'L', 2), narmastFria(fri, null, 7)], [null, 2]);
});

test('bara där handen är helt fri går den att flytta, så att en ruta bredvid en låst aldrig säger att armen inte når', () => {
  const nastan = FRI.R.flatMap((del, nr) => (del > 0 && del < 0.95 ? [nr] : []));
  assert.ok(nastan.length > 5);
  assert.deepEqual(nastan.filter((nr) => kanFlyttas(FRI, 'R', nr)), []);
  const fria = FRI.R.flatMap((_, nr) => (kanFlyttas(FRI, 'R', nr) ? [nr] : []));
  assert.ok(fria.length > 10);
  for (const nr of fria) assert.equal(gor(borjan(GIV), drag(nr, [0, 0.02, 0])).besked.slag, 'blev', `ruta ${nr}`);
});

test('varje drag som går att göra klarar provaRorelse, och i ytterrutor, handbyte och landning är handen och kortet källans', () => {
  let gjorda = 0;
  for (const kalla of [GIV, OVER]) {
    const fore = JSON.stringify(kalla);
    const fri = frihet(kalla, MATT);
    const [sist, landning] = [rutor(kalla).length - 1, kalla.landning!];
    for (const sida of ['R', 'L', null] as const) {
      const fasta = fri[sida ?? 'blick'].flatMap((del, n) => (del === 0 ? [n] : []));
      for (const n of [0, sist, kalla.handbyte ?? 0, ...(sida === 'R' ? [landning, landning + 1] : [])]) assert.ok(fasta.includes(n), `${sida}, ruta ${n}`);
      for (let nr = 1; nr < rutor(kalla).length; nr += 6) {
        if (!kanFlyttas(fri, sida, nr)) continue;
        let historik = borjan(kalla);
        for (const [dx, dy] of [[30, 0], [0, -30], [-90, 0], [0, 150]] as const) {
          const flytt = franSkarmen(dx, dy, 0.0015);
          const fast = nuet(historik).rorelse;
          ({ historik } = gor(historik, sida ? drag(nr, flytt, { sida }) : blick(nr, flytt, dx > 0), matSparet, kalla));
          const { rorelse } = nuet(historik);
          const vad = `${kalla.namn}, ${sida ?? 'blicken'}, ruta ${nr}, ${dx}, ${dy}`;
          assert.deepEqual(provaRorelse(rorelse), [], vad);
          for (const n of fasta) assert.deepEqual(rutor(rorelse)[n], rutor(kalla)[n], `${vad}, ruta ${n}`);
          assert.deepEqual(rutor(rorelse)[landning]!.card, rutor(kalla)[landning]!.card, vad);
          if (rorelse !== fast) gjorda++;
        }
      }
    }
    assert.equal(JSON.stringify(kalla), fore);
  }
  assert.ok(gjorda > 60, `bara ${gjorda} drag flyttade något`);
});

test('ångra går tillbaka ett drag i taget, i fyra steg till källan själv', () => {
  const dragen = [drag(BAR, [0, 0.03, 0]), drag(HEM, [0.02, 0.02, 0]), drag(BAR, [0.02, 0, 0], { sida: 'L' }), blick(BAR, [0.1, 0, 0])];
  const lagen: Historik[] = [borjan(GIV)];
  for (const ett of dragen) lagen.push(gor(lagen.at(-1)!, ett).historik);
  assert.deepEqual(lagen.map((h) => h.length), [1, 2, 3, 4, 5]);
  assert.deepEqual(nuet(lagen[4]!).drag, dragen);
  // Efter Ångra säger raden det förra dragets del, inte den som drogs sist.
  assert.deepEqual(lagen.map((h) => nuet(h).besked.del), [null, 'hand', 'hand', 'hand', 'blick']);
  let historik = lagen[4]!;
  for (const steg of [3, 2, 1, 0]) {
    historik = angra(historik);
    assert.equal(nuet(historik).rorelse, nuet(lagen[steg]!).rorelse);
  }
  assert.equal(nuet(historik).rorelse, GIV);
  assert.deepEqual(nuet(historik).besked, { slag: 'kallan', cm: 0, begart: 0, regel: null, del: null });
  assert.equal(nuet(angra(historik)).rorelse, GIV);
});

test('ett nytt drag på samma ställe börjar från det som blev, och Ångra tar bara det', () => {
  const ned = gor(borjan(GIV), drag(HEM, [0, -0.3, 0]));
  assert.equal(ned.besked.slag, 'tar-emot');
  assert.ok(ned.besked.cm > 0.1 && ned.besked.cm < 15, `${ned.besked.cm}`);
  // Hade det börjat från det begärda hade handen stått kvar vid filten.
  const upp = gor(ned.historik, drag(HEM, [0, 0.02, 0]));
  assert.equal(nuet(upp.historik).drag.length, 1);
  const hojd = (h: Historik): number => rutor(nuet(h).rorelse)[HEM]!.R.w[1]!;
  nara(hojd(upp.historik) - hojd(ned.historik), 0.02, 1e-3, 'handen');
  assert.equal(nuet(angra(upp.historik)).rorelse, nuet(ned.historik).rorelse);

  // Den andra handen, en annan tid och blicken utan huvudet är egna drag.
  const fyra = alla(GIV, drag(BAR, [0, 0.02, 0]), drag(BAR, [0, 0.02, 0], { sida: 'L' }), drag(HEM, [0, 0.02, 0]), blick(BAR, [0.05, 0, 0]), blick(BAR, [0.05, 0, 0], false));
  assert.equal(nuet(fyra).drag.length, 5);
});

test('tillbaka dit man började är källan, och det draget går också att ångra', () => {
  const ut = gor(borjan(GIV), drag(BAR, [0, 0.03, 0]));
  nara(ut.besked.cm, 3, 1e-6, 'så långt');
  assert.equal(ut.besked.slag, 'blev');
  const hem = gor(ut.historik, drag(BAR, [0, -0.03, 0]));
  assert.deepEqual([nuet(hem.historik).rorelse === GIV, nuet(hem.historik).drag, hem.besked.slag, hem.historik.length], [true, [], 'kallan', 3]);
  assert.equal(nuet(angra(hem.historik)).rorelse, nuet(ut.historik).rorelse);
});

test('tar filten emot säger beskedet inte att armen är för kort, och ett drag som inte rör något läggs inte till', () => {
  const ned = gor(borjan(GIV), drag(HEM, [0, -0.3, 0]));
  // Ett litet steg till åt samma håll, som med en piltangent.
  const igen = gor(ned.historik, drag(HEM, [0, -0.005, 0]));
  assert.equal(igen.besked.slag, 'tar-emot');
  nara(igen.besked.cm, ned.besked.cm, 0.05, 'så långt det redan var');
  assert.equal(igen.historik, ned.historik);
  // Inget drag alls.
  assert.deepEqual(gor(ned.historik, drag(HEM, [0, 0, 0])), { historik: ned.historik, besked: nuet(ned.historik).besked });
});

test('armen når inte längre bara när den är sträckt, eller när dockans arm tar slut', () => {
  for (const [nr, sida] of [[BAR, 'R'], [HEM, 'R'], [BAR, 'L']] as const) {
    const ut = gor(borjan(GIV), drag(nr, [0, 0, 0.5], { sida }));
    assert.equal(ut.besked.slag, 'nar-inte', `${sida}, ruta ${nr}`);
    // Ett steg till åt samma håll säger samma sak.
    assert.equal(gor(ut.historik, drag(nr, [0, 0, 0.01], { sida })).besked.slag, 'nar-inte');
  }
  const kort = gor(borjan(GIV), drag(BAR, [0, 0.04, 0]), (a, b) => matSparet(a, b).map((u) => ({ ...u, andel: 0.3, racker: false })));
  assert.equal(kort.besked.slag, 'nar-inte');
});

test('stoppas resten av ett drag helt är rörelsen källan, och nästa drag börjar därifrån', () => {
  // Handen ligger redan vid filten på vägen hem, så nedåt går inget.
  const ned = Math.min(...rutor(GIV)[HEM]!.R.p.map((p) => p[1]!)) - 0.004;
  const sankt = (p: readonly number[]): number[] => [p[0]!, p[1]! - ned, p[2]!];
  const lag = fryst({ ...GIV, spar: { ...GIV.spar, frames: rutor(GIV).map((ruta, n) => (n === HEM ? { ...ruta, R: { ...ruta.R, w: sankt(ruta.R.w), p: ruta.R.p.map(sankt) } } : ruta)) } });
  const steg = (historik: Historik, hojd: number) => gor(historik, drag(HEM, [0, hojd, 0]), matSparet, lag);
  const emot = steg(borjan(lag), -0.01).besked;
  assert.deepEqual([emot.slag, emot.cm, Math.round(emot.begart * 100) / 100], ['tar-emot', 0, 1]);
  const upp = steg(borjan(lag), 0.02);
  const igen = steg(upp.historik, -0.03);
  assert.deepEqual([nuet(igen.historik).rorelse === lag, nuet(igen.historik).drag, igen.besked.slag], [true, [], 'kallan']);
  nara(steg(igen.historik, 0.01).besked.cm, 1, 1e-6, 'nästa drag');
});

test('beskedet är det som blev på dockan, inte det som begärdes', () => {
  const pa = (del: number) => gor(borjan(GIV), drag(BAR, [0, 0.04, 0]), (a, b) => matSparet(a, b).map((u) => ({ ...u, blev: [0, 0.04 * del, 0], andel: del, racker: del >= 0.5 })));
  assert.deepEqual([pa(0.25), pa(0.75)].map(({ besked: { slag, cm, begart } }) => [slag, ...[cm, begart].map((x) => Math.round(x * 10) / 10)]), [['nar-inte', 1, 4], ['blev', 3, 4]]);
  // Det som inte blev av följer inte med till nästa drag.
  const [nasta] = nuet(gor(pa(0.25).historik, drag(BAR, [0.01, 0, 0])).historik).drag;
  assert.deepEqual(nasta!.flytt.map((x) => Math.round(x * 1e4) / 1e4), [0.01, 0.01, 0]);
});

test('ett drag som gör något sämre läggs inte på, och allt är som förut', () => {
  const ett = gor(borjan(GIV), drag(BAR, [0, 0.02, 0])).historik;
  for (const regel of ['handleden', 'filten', 'kortet'] as const) {
    const samre: Samre = { regel, sida: 'R', ruta: HEM, mer: 3, enhet: 'mm' };
    // Felet räknas vilket av dragen det än står på.
    for (const plats of [0, 1]) {
      const { historik, besked } = gor(ett, drag(HEM, [0, 0.05, 0]), (a, b) => matSparet(a, b).map((u) => (u.andring === plats ? { ...u, samre: [samre] } : u)));
      assert.equal(historik, ett);
      assert.deepEqual(besked, { slag: 'stoppat', cm: 0, begart: 0, regel, del: 'hand' });
    }
  }
});

test('orden säger det som blev av det som drogs, och bara ett tal när det är samma', () => {
  assert.deepEqual(
    [ord.blev('hand', 10.1, 14.7), ord.blev('hand', 3, 3), ord.blev('blick', 9.8, 10), ord.narInte(8, 20), ord.tarEmot(0.4, 5.2), ord.blickenNarInte(2, 9)],
    [
      'Handen flyttades 10,1 av 14,7 cm.', 'Handen flyttades 3 cm.', 'Blicken flyttades 9,8 cm.', 'Armen når inte längre. Handen flyttades 8 av 20 cm.',
      'Något tar emot. Handen flyttades 0,4 av 5,2 cm.', 'Blicken når inte längre. Den flyttades 2 av 9 cm.',
    ],
  );
  // Aldrig samma tal två gånger.
  assert.equal(ord.blev('hand', 0.26, 0.3), 'Handen flyttades 0,3 cm.');
});
