// Scenen i Justera med påhittad uppspelare, hämtning och bakare. Spåren är gjorda i kod, och justeringen räknas på riktigt. Inget
// här väntar på att en rörelse spelas klart: provet säger själv när dockan är framme, och när skärmen ritar en bild.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { KortId } from '@scout/innehall-bord/format';
import { baknyckel, type Bakare } from '@scout/innehall-rigg/baka';
import { bakningUr, packaBakning } from '@scout/innehall-rigg/bakfil';
import type { Utfall } from '@scout/innehall-rigg/matjustering';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { helGiv, kallkort, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import type { Bordsbild, Docka, Dockled, Dockval, Pose, Uppspelare, Uppspelarval } from '@scout/visning-scen3d';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import type { Vald } from '../grannar.ts';
import { type Justerkod, type Justerlage, skapaJusterscen } from '../justerscen.ts';
import { filnamn } from '../leden.ts';
import { kartunderlag } from '../underlag.ts';

const { rutor } = kartunderlag();
const giv = (plats: number, fran = 'A2.3', till = 'A2.3'): Vald => {
  const ruta = rutor.find(({ id }) => id === `ge-kort.p${plats}.h1.k1`)!;
  return { ruta, vag: ruta.vagar.find((vag) => vag.fran === fran && vag.till === till)! };
};
const [TREAN, FYRAN, FEMMAN] = [giv(3), giv(4), giv(5)];
const FOLJDEN = { vald: FYRAN, fore: TREAN, efter: FEMMAN };
const FILERNA = [TREAN, FYRAN, FEMMAN].map(filnamn) as [string, string, string];
const FIGUR = 'figur.glb';

const sparet = (plats: number): Rorelse => ({ ...helGiv(kallkort(`P${plats}H1C1` as KortId)), id: `prov-${plats}`, handling: 'ge-kort' });
const sparfil = (rorelse: unknown, docka = 'figuren'): Response => Response.json({ docka, rorelse });
const KALLAN = sparet(4);
const SIST = KALLAN.spar.frames.length - 1;
const TAKT = KALLAN.bilderPerSekund;
/** Rutan där höger hand bär kortet. */
const BAR = 33;

/** Grannens bakade fil. */
async function bakadFil(): Promise<Response> {
  const ankare = { namn: 'A2.3', version: 'a2.3-prov' };
  const stallning = { leder: { hand: { lage: [0, 0.1, 0] } }, kort: null, former: {} };
  return new Response((await packaBakning(bakningUr({
    nyckel: 'ur-filen', handling: 'prov', plats: null, hand: null, kort: null, riktning: null, fran: ankare, till: ankare,
    bilderPerSekund: 30, landning: null, handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, 1],
  }, [stallning, stallning]))) as Uint8Array<ArrayBuffer>);
}

type Svar = (signal: AbortSignal) => Response | Promise<Response>;
const finnsInte: Svar = () => new Response(null, { status: 404 });
const klar = (lage: Justerlage | undefined) => {
  assert.ok(lage?.slag === 'klar', `läget är ${lage?.slag}`);
  return lage;
};
/** Tills läget är hämtat, eller stoppat. Ett läge som låser sig i hämtningen fäller provet efteråt. */
async function hamtat(lagen: readonly Justerlage[]): Promise<void> {
  for (let varv = 0; varv < 2000 && lagen.at(-1)?.slag === 'hamtar'; varv++) await new Promise(setImmediate);
}

/** `svar` byts under provet: ett svar per fil, annars spåren, figuren och 404. `utfall` ändrar det som mäts på dockan. */
function rigga({ svar = {}, foljd = FOLJDEN, ladda, bakas = () => true }: {
  svar?: Record<string, Svar>; foljd?: Parameters<typeof skapaJusterscen>[2]; ladda?: () => Promise<never>; bakas?: (rorelse: Rorelse) => boolean;
} = {}) {
  const anrop: { fil: string; val: RequestInit | undefined }[] = [];
  const lagen: Justerlage[] = [];
  const handelser: string[] = [];
  const poser: Pose[] = [];
  const lagda: Bordsbild[] = [];
  const raknade: { rorelse: Rorelse; nr: number }[] = [];
  const bakade: Rorelse[] = [];
  const spelningar: { led: readonly Dockled[]; bord: Bordsbild | undefined; klar: () => void }[] = [];
  const dockval: Dockval[] = [];
  const scener: { fel: Uppspelarval['fel']; stangd: boolean; storlek: () => void }[] = [];
  const bilder: (() => void)[] = [];
  const mat = { antal: 0, utfall: (u: Utfall): Utfall => u };
  let laddningar = 0;

  const bakare: Bakare = {
    get rad(): never {
      throw new Error('Justera läser aldrig dockans rad.');
    },
    async bakad(rorelse) {
      assert.equal(rorelse.id, baknyckel(rorelse.id, rorelse), 'den riktiga bakaren nekar en annan nyckel');
      bakade.push(rorelse);
      if (!bakas(rorelse)) throw new Error('Handen går under filten.');
      return { bakning: { huvud: { nyckel: rorelse.id, fran: rorelse.fran, till: rorelse.till } } } as Awaited<ReturnType<Bakare['bakad']>>;
    },
    ruta(rorelse, nr) {
      raknade.push({ rorelse, nr });
      const { card } = rorelse.spar.frames[nr]!;
      return { leder: {}, kort: card ? { c: card.c, l: card.l, n: card.n } : null, former: {} };
    },
    mat(fore, efter) {
      mat.antal++;
      assert.ok(efter.gjordUr?.satt === 'justerad' && efter.gjordUr.rorelse === fore.id);
      return efter.gjordUr.andringar.map(({ tid, flytt }, andring) =>
        mat.utfall({ andring, ruta: Math.round(tid * TAKT), begart: flytt, blev: flytt, andel: 1, racker: true, samre: [] }));
    },
  };
  const docka = {
    spela(led, val) {
      handelser.push('spela');
      spelningar.push({ led, bord: val?.bord, klar: () => val?.klar?.() });
    },
  } as Partial<Docka> as Docka;
  const skapaUppspelare = ({ fel }: Uppspelarval): Uppspelare => {
    const scen = { fel, stangd: false, storlek: () => {} };
    scener.push(scen);
    return {
      klar: Promise.resolve(),
      bytTillbehor() {},
      lagg(bild) {
        handelser.push('lagg');
        lagda.push(bild);
      },
      async docka(val) {
        dockval.push(val);
        return docka;
      },
      visaPose(pose) {
        handelser.push('pose');
        poser.push(pose);
      },
      punkt: (del, sida) => (poser.length ? { x: sida === 'R' ? 100 : 200, y: del === 'blick' ? 50 : 150, meter: 0.001 } : null),
      vidPlatser(cb) {
        scen.storlek = () => cb([]);
        return () => true;
      },
      stang: () => void (scen.stangd = true),
    } as Partial<Uppspelare> as Uppspelare;
  };
  const spar: Record<string, Svar> = Object.fromEntries(FILERNA.map((fil, i) => [`${fil}.spar`, () => sparfil(sparet(i + 3))]));
  const svaren: Record<string, Svar> = { ...spar, [FIGUR]: () => new Response('figuren'), ...svar };
  const scen = skapaJusterscen(
    {} as HTMLCanvasElement,
    { bordsfil: '/filer/bord.glb', dockfiler: '/filer/docka/', bord: BORDEN[0]!, sko: SKOR[0]!, slask: SLASKAR[0]! },
    foljd,
    (lage) => void lagen.push(lage),
    {
      async hamta(adress, val) {
        assert.ok(String(adress).startsWith('/filer/docka/'), `${String(adress)}`);
        const fil = String(adress).slice('/filer/docka/'.length);
        anrop.push({ fil, val });
        return (svaren[fil] ?? finnsInte)(val!.signal!);
      },
      async ladda(): Promise<Justerkod> {
        laddningar++;
        return ladda ? ladda() : { skapaUppspelare, baknyckel, skapaBakare: async () => bakare };
      },
      vidBild: (gor) => void bilder.push(gor),
    },
  );
  return {
    scen, svaren, anrop, lagen, handelser, poser, lagda, raknade, bakade, spelningar, dockval, scener, bilder, mat, laddningar: () => laddningar,
    nu: () => klar(lagen.at(-1)),
    /** Skärmen ritar nästa bild. */
    rita: () => bilder.splice(0).forEach((gor) => gor()),
  };
}
async function oppen(val?: Parameters<typeof rigga>[0]) {
  const r = rigga(val);
  await hamtat(r.lagen);
  r.scen.tid(BAR / TAKT);
  return r;
}
const hojden = ({ rorelse, nr }: { rorelse: Rorelse; nr: number }): number => rorelse.spar.frames[nr]!.R.w[1]! - KALLAN.spar.frames[nr]!.R.w[1]!;

test('läget öppnas med spåret och figuren, på en ruta där höger hand är fri, och bara med GET', async () => {
  const r = rigga();
  await hamtat(r.lagen);
  assert.deepEqual(r.anrop.map(({ fil }) => fil), [`${FILERNA[1]}.spar`, FIGUR]);
  assert.deepEqual(r.dockval, [{ fil: '/filer/docka/docka.glb', vila: null }]);
  assert.equal(r.lagen[0]!.slag, 'hamtar');
  const { handtag, langd, besked, steg, spelar, forut, gickInte } = r.nu();
  assert.deepEqual(handtag.R, { x: 100, y: 150, fri: true });
  assert.deepEqual([langd, besked.slag, steg, spelar, forut, gickInte], [SIST / TAKT, 'kallan', 0, false, false, false]);

  // Hela vägen: dra, släpp, spela, jämför och ångra. Inget skickas.
  r.scen.dra('hand', 'R', 0, -20, true);
  r.scen.slapp();
  await r.scen.spela();
  r.scen.forut(true);
  r.scen.angra();
  assert.ok(r.anrop.length > 2);
  for (const { fil, val } of r.anrop) assert.deepEqual(Object.keys(val!), ['signal'], fil);
});

test('saknas spåret eller figuren är läget saknas, och 3D-koden hämtas aldrig', async () => {
  for (const fil of [`${FILERNA[1]}.spar`, FIGUR]) {
    const r = rigga({ svar: { [fil]: finnsInte } });
    await hamtat(r.lagen);
    assert.deepEqual([r.lagen.map(({ slag }) => slag), r.laddningar(), r.scener], [['hamtar', 'saknas'], 0, []], fil);
    r.scen.dra('hand', 'R', 0, -20, true);
    r.scen.slapp();
    await r.scen.spela();
    assert.equal(r.lagen.length, 2);
  }
});

test('en trasig fil, ett fel på servern och en hämtning som hänger ger fel', async (t: TestContext) => {
  const tider: number[] = [];
  t.mock.method(AbortSignal, 'timeout', (ms: number) => (tider.push(ms), AbortSignal.abort(new Error('för sent'))));
  const spar = `${FILERNA[1]}.spar`;
  const fall: [string, string, Svar][] = [
    ['trasig', spar, () => new Response('{')],
    ['tom', spar, () => Response.json(null)],
    ['utan rutor', spar, () => sparfil({ ...KALLAN, spar: { ...KALLAN.spar, frames: [] } })],
    ['ett kort som glider efter landningen', spar, () => sparfil({ ...KALLAN, spar: { ...KALLAN.spar, frames: KALLAN.spar.frames.map((ruta, n) => (n === SIST ? { ...ruta, card: { ...ruta.card!, c: ruta.card!.c.map((x) => x + 0.01) } } : ruta)) } })],
    ['ett annat bord', spar, () => sparfil({ ...KALLAN, bordsform: 'rak' })],
    ['redan justerad', spar, () => sparfil({ ...KALLAN, gjordUr: { rorelse: 'x', version: 1, satt: 'justerad', andringar: [{ del: 'blick', sida: null, tid: 0, varar: 1, flytt: [0, 0, 0], huvud: true }] } })],
    ['fel på servern', FIGUR, () => new Response(null, { status: 500 })],
    ['hänger', FIGUR, (signal) => new Promise((_klar, nekad) => (signal.aborted ? nekad(signal.reason as Error) : undefined))],
  ];
  for (const [vad, fil, svar] of fall) {
    const r = rigga({ svar: { [fil]: svar } });
    await hamtat(r.lagen);
    assert.deepEqual(r.lagen.map(({ slag }) => slag), ['hamtar', 'fel'], vad);
  }
  assert.deepEqual(new Set(tider), new Set([15_000]));
});

test('3D-kod som inte går att hämta eller hänger, och tappad grafik, ger fel och stänger scenen', async (t: TestContext) => {
  const r = rigga({ ladda: () => Promise.reject(new Error('Loading chunk failed')) });
  await hamtat(r.lagen);
  assert.equal(r.lagen.at(-1)!.slag, 'fel');

  const tappad = await oppen();
  tappad.scener[0]!.fel('Bilden tappades.');
  assert.deepEqual([tappad.lagen.at(-1), tappad.scener[0]!.stangd], [{ slag: 'fel' }, true]);
  const antal = tappad.lagen.length;
  tappad.scen.tid(0);
  tappad.scen.forut(true);
  assert.equal(tappad.lagen.length, antal);

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hanger = rigga({ ladda: () => new Promise(() => {}) });
  for (let varv = 0; varv < 20; varv++) await new Promise(setImmediate);
  t.mock.timers.tick(29_999);
  await new Promise(setImmediate);
  assert.deepEqual(hanger.lagen, [{ slag: 'hamtar' }]);
  t.mock.timers.tick(1);
  for (let varv = 0; varv < 5; varv++) await new Promise(setImmediate);
  assert.deepEqual(hanger.lagen.at(-1), { slag: 'fel' });
});

test('under draget räknas bara rutan som syns, och bara det senaste läget', async () => {
  const r = await oppen();
  const fore = r.raknade.length;
  for (const dy of [-5, -10, -30]) r.scen.dra('hand', 'R', 0, dy, true);
  assert.equal(r.raknade.length, fore);
  r.rita();
  assert.equal(r.raknade.length, fore + 1);
  const [raknad] = r.raknade.slice(-1);
  assert.equal(raknad!.nr, BAR);
  // 30 punkter på 1 mm. Kameran ser snett nedåt, så lite av draget går inåt bordet.
  assert.ok(hojden(raknad!) > 0.027 && hojden(raknad!) < 0.03, `${hojden(raknad!)}`);
  assert.deepEqual([r.mat.antal, r.nu().steg, r.bilder.length], [0, 0, 0]);

  // Släppet räknar det sista draget, också när skärmen inte har hunnit rita det.
  r.scen.dra('hand', 'R', 0, -40, true);
  r.scen.slapp();
  assert.equal(r.mat.antal, 1);
  const { besked, steg } = r.nu();
  assert.deepEqual([besked.slag, Math.round(besked.cm * 100) / 100, steg], ['blev', 4, 1]);
  const antal = r.raknade.length;
  r.rita();
  assert.equal(r.raknade.length, antal);

  // Nästa drag börjar där handen är nu, och Ångra tar bara det.
  r.scen.dra('hand', 'R', 0, -10, true);
  r.scen.slapp();
  assert.ok(Math.abs(r.nu().besked.cm - 5) < 0.01);
  // Ett drag som pågår tas tillbaka först, och de som är släppta är kvar.
  r.scen.dra('hand', 'R', 0, -50, true);
  r.scen.angra();
  assert.equal(r.nu().steg, 2);
  r.scen.angra();
  assert.deepEqual([r.nu().steg, Math.round(r.nu().besked.cm)], [1, 4]);
  r.scen.angra();
  assert.deepEqual([r.nu().steg, r.nu().besked.slag, r.raknade.at(-1)!.rorelse.gjordUr], [0, 'kallan', null]);
});

test('ett låst handtag säger last och rör inget, och vid en annan tid går det igen', async () => {
  const r = await oppen();
  for (const nr of [0, KALLAN.handbyte!, KALLAN.landning!, SIST]) {
    r.scen.tid(nr / TAKT);
    assert.deepEqual([r.nu().tid, r.nu().handtag.R!.fri], [nr / TAKT, false]);
    const fore = r.raknade.length;
    r.scen.dra('hand', 'R', 0, -30, true);
    r.rita();
    r.scen.slapp();
    assert.deepEqual([r.nu().besked.slag, r.nu().steg, r.raknade.length, r.mat.antal], ['last', 0, fore, 0]);
  }
  r.scen.tid(BAR / TAKT);
  assert.deepEqual([r.nu().besked.slag, r.nu().handtag.R!.fri], ['kallan', true]);
  // En tid utanför rörelsen blir den första eller sista rutan.
  for (const [tid, blev] of [[-3, 0], [99, SIST / TAKT]] as const) {
    r.scen.tid(tid);
    assert.equal(r.nu().tid, blev);
  }
});

test('ett drag som gör något sämre tas tillbaka, och skärmen visar det som var', async () => {
  const r = await oppen();
  r.mat.utfall = (u) => ({ ...u, samre: [{ regel: 'handleden', sida: 'R', ruta: BAR, mer: 4, enhet: 'grader' }] });
  r.scen.dra('hand', 'R', 0, -30, true);
  r.rita();
  assert.ok(hojden(r.raknade.at(-1)!) > 0.02);
  r.scen.slapp();
  assert.deepEqual([r.nu().besked, r.nu().steg, hojden(r.raknade.at(-1)!)], [{ slag: 'stoppat', cm: 0, begart: 0, regel: 'handleden', del: 'hand' }, 0, 0]);
});

test('blicken flyttar punkten hon ser på, och valet om huvudet följer med i receptet', async () => {
  const r = await oppen();
  for (const huvud of [true, false]) {
    r.scen.dra('blick', null, 50, 0, huvud);
    r.scen.slapp();
  }
  const { gjordUr } = r.raknade.at(-1)!.rorelse;
  assert.ok(gjordUr?.satt === 'justerad');
  assert.deepEqual(gjordUr.andringar.map(({ del, sida, huvud }) => [del, sida, huvud]), [['blick', null, true], ['blick', null, false]]);
  assert.ok(r.poser.at(-1)!.blick![0] - KALLAN.spar.frames[BAR]!.g[0]! > 0.09);
  // En hand har inget val för huvudet.
  r.scen.dra('hand', 'L', 0, -20, true);
  r.scen.slapp();
  assert.equal(r.nu().besked.slag, 'blev');
});

test('jämför visar källan utan handtag, och går tillbaka till det justerade', async () => {
  const r = await oppen();
  r.scen.dra('hand', 'R', 0, -30, true);
  r.scen.slapp();
  r.scen.forut(true);
  assert.deepEqual([r.nu().forut, r.nu().handtag, r.nu().steg, hojden(r.raknade.at(-1)!)], [true, { R: null, L: null, blick: null }, 1, 0]);
  const antal = r.raknade.length;
  r.scen.dra('hand', 'R', 0, -30, true);
  r.rita();
  r.scen.slapp();
  assert.equal(r.raknade.length, antal);
  // Spela visar också källan.
  await r.scen.spela();
  assert.equal(r.spelningar[0]!.led[1]!.bakning!.huvud.nyckel, baknyckel('0'.repeat(12), KALLAN));
  r.scen.forut(false);
  assert.deepEqual([r.nu().forut, r.nu().steg, r.nu().spelar], [false, 1, false]);
  assert.ok(hojden(r.raknade.at(-1)!) > 0.02);
});

test('Ångra medan källan visas går tillbaka till det justerade, så att det syns vad som togs bort', async () => {
  const r = await oppen();
  for (const dy of [-30, -20]) {
    r.scen.dra('hand', 'R', 0, dy, true);
    r.scen.slapp();
  }
  r.scen.forut(true);
  r.scen.angra();
  assert.deepEqual([r.nu().forut, r.nu().steg, r.nu().handtag.R?.fri, Math.round(r.nu().besked.cm)], [false, 1, true, 3]);
  const hojd = hojden(r.raknade.at(-1)!);
  assert.ok(hojd > 0.02 && hojd < 0.03, `${hojd}`);
});

test('läget säger den närmaste tiden där handen går att flytta, och ingen tid för en rörelse som är för kort', async () => {
  const r = await oppen();
  assert.equal(r.nu().friTid.R, BAR / TAKT);
  for (const nr of [0, KALLAN.handbyte!, KALLAN.landning!, SIST]) {
    r.scen.tid(nr / TAKT);
    for (const vem of ['R', 'L', 'blick'] as const) {
      r.scen.tid(nr / TAKT);
      r.scen.tid(r.nu().friTid[vem]!);
      assert.equal(r.nu().handtag[vem]!.fri, true, `${vem} från ruta ${nr}`);
    }
  }
  // Början av vägen till skon: 13 rutor, som provdockans klipp. Allt är för nära en ände.
  const kort = { ...KALLAN, kort: null, plats: null, hand: null, landning: null, handbyte: null, spar: { hip: KALLAN.spar.hip, frames: KALLAN.spar.frames.slice(0, 13).map((ruta) => ({ ...ruta, card: null })) } };
  const litet = rigga({ svar: { [`${FILERNA[1]}.spar`]: () => sparfil(kort) } });
  await hamtat(litet.lagen);
  assert.deepEqual([litet.nu().friTid, litet.nu().tid, litet.nu().handtag.R!.fri], [{ R: null, L: null, blick: null }, 0, false]);
});

test('kortet läggs på bordet från landningen, före posen, och då är handen tom', async () => {
  const r = await oppen();
  assert.deepEqual(r.lagda.at(-1)!.kort.map(({ id }) => id), ['P3H1C1']);
  assert.ok(r.poser.at(-1)!.stallning.kort);
  r.handelser.length = 0;
  r.scen.tid(KALLAN.landning! / TAKT);
  assert.deepEqual(r.handelser, ['lagg', 'pose']);
  assert.deepEqual(r.lagda.at(-1)!.kort.map(({ id }) => id), ['P3H1C1', 'P4H1C1']);
  assert.equal(r.poser.at(-1)!.stallning.kort, null);
  // Korten läggs bara om när de ändras.
  r.scen.tid(SIST / TAKT);
  assert.deepEqual(r.handelser, ['lagg', 'pose', 'pose']);

  // I ett överlapp tar nästa kort ur skon över efter landningen. Det syns i handen.
  const foljd = { vald: giv(4, 'A2M', 'A2M'), fore: null, efter: null };
  const over = { ...overlapp(kallkort('P4H1C1')), handling: 'ge-kort' };
  const o = await oppen({ foljd, svar: { [`${filnamn(foljd.vald)}.spar`]: () => sparfil(over) } });
  const syns = [over.landning! - 1, over.landning!, over.spar.frames.length - 1].map((nr) => (o.scen.tid(nr / TAKT), o.poser.at(-1)!.stallning.kort !== null));
  assert.deepEqual(syns, [true, false, true]);
});

test('Spela ger grannen före, det justerade klippet och grannen efter, och sedan är hon tillbaka i rutan', async () => {
  const r = await oppen({ svar: { [`${FILERNA[2]}.spar`]: finnsInte, [FILERNA[2]]: bakadFil } });
  r.scen.dra('hand', 'R', 0, -30, true);
  r.scen.slapp();
  const spelas = r.scen.spela();
  assert.deepEqual([r.nu().spelar, r.nu().handtag.R], [true, null]);
  await spelas;
  const [spelning] = r.spelningar;
  // Grannen före är räknad ur sitt spår, och grannen efter har bara en bakad fil.
  assert.deepEqual(spelning!.led.map(({ bakning, lagger }) => [bakning!.huvud.nyckel, lagger!.id]), [
    [baknyckel('0'.repeat(12), sparet(3)), 'P3H1C1'], ['000000000000-ge-kort-A2.3-A2.3-justerad', 'P4H1C1'], ['ur-filen', 'P5H1C1'],
  ]);
  assert.deepEqual(spelning!.bord, { kort: [] });
  assert.ok(hojden({ rorelse: r.bakade.find(({ gjordUr }) => gjordUr)!, nr: BAR }) > 0.02);

  r.handelser.length = 0;
  spelning!.klar();
  assert.deepEqual([r.nu().spelar, r.nu().gickInte, r.nu().steg, r.handelser], [false, false, 1, ['lagg', 'pose']]);
  // En gång till: allt är redan hämtat och bakat.
  const [hamtade, bakat] = [r.anrop.length, r.bakade.length];
  await r.scen.spela();
  assert.deepEqual([r.spelningar.length, r.anrop.length, r.bakade.length], [2, hamtade, bakat]);
});

test('en granne som saknas eller hör till en annan figur stoppar inte de andra, och hämtas igen', async () => {
  const r = await oppen({ svar: { [`${FILERNA[0]}.spar`]: finnsInte, [`${FILERNA[2]}.spar`]: () => sparfil(sparet(5), 'en annan figur') } });
  await r.scen.spela();
  assert.deepEqual(r.spelningar[0]!.led.map(({ bakning }) => bakning !== null), [false, true, false]);
  assert.equal(r.nu().gickInte, false);
  r.spelningar[0]!.klar();
  r.svaren[FILERNA[0]] = bakadFil;
  await r.scen.spela();
  assert.deepEqual(r.spelningar[1]!.led.map(({ bakning }) => bakning !== null), [true, true, false]);

  // Utan grannar spelas klippet för sig.
  const ensam = await oppen({ foljd: { vald: FYRAN, fore: null, efter: null } });
  await ensam.scen.spela();
  assert.equal(ensam.spelningar[0]!.led.length, 1);
});

test('går klippet inte att baka säger läget det, och dragen är kvar', async () => {
  const r = await oppen({ bakas: ({ gjordUr }) => gjordUr === null });
  r.scen.dra('hand', 'R', 0, -30, true);
  r.scen.slapp();
  await r.scen.spela();
  assert.deepEqual([r.spelningar.length, r.nu().gickInte, r.nu().spelar, r.nu().steg, r.nu().handtag.R?.fri], [0, true, false, 1, true]);
  r.scen.angra();
  assert.equal(r.nu().gickInte, false);
  await r.scen.spela();
  assert.equal(r.spelningar.length, 1);
});

test('det som görs medan klippen bakas eller spelas stoppar uppspelningen', async () => {
  const r = await oppen();
  const spelas = r.scen.spela();
  r.scen.tid(BAR / TAKT);
  await spelas;
  assert.deepEqual([r.spelningar.length, r.nu().spelar], [0, false]);

  await r.scen.spela();
  r.scen.tid(0);
  const antal = r.lagen.length;
  r.spelningar[0]!.klar();
  assert.deepEqual([r.lagen.length, r.nu().tid, r.nu().spelar], [antal, 0, false]);
  // Dockan hade lagt kort på bordet, så korten läggs om.
  assert.deepEqual(r.lagda.at(-1)!.kort.map(({ id }) => id), ['P3H1C1']);
});

test('handtagen följer med när ytan ändrar storlek, och efter stang händer inget mer', async () => {
  const r = await oppen();
  const antal = r.lagen.length;
  r.scener[0]!.storlek();
  assert.equal(r.lagen.length, antal + 1);
  r.scen.dra('hand', 'R', 0, -30, true);
  r.scen.stang();
  r.rita();
  r.scen.slapp();
  r.scen.tid(0);
  r.scener[0]!.storlek();
  r.scener[0]!.fel('Bilden tappades.');
  await r.scen.spela();
  assert.deepEqual([r.lagen.length, r.scener[0]!.stangd], [antal + 1, true]);

  // Stängd mitt i hämtningen: ingen scen blir kvar, och inget läge kommer, vad hämtningen än ger.
  const figuren: readonly Svar[] = [() => new Response('figuren'), finnsInte, () => new Response(null, { status: 500 })];
  for (const svar of figuren) {
    const tidigt = rigga({ svar: { [FIGUR]: svar } });
    tidigt.scen.stang();
    for (let varv = 0; varv < 50; varv++) await new Promise(setImmediate);
    assert.deepEqual([tidigt.lagen, tidigt.scener.filter((scen) => !scen.stangd)], [[{ slag: 'hamtar' }], []]);
  }
});
