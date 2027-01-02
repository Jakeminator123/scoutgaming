import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Plats } from '@scout/innehall-bord/format';
import type { Andring, Rorelse } from '../format.ts';
import { provaRorelse } from '../kontroll.ts';
import { helGiv, kallkort, markerUt, overlapp } from './provspar.ts';

const PLATSER: readonly Plats[] = [1, 2, 3, 4, 5, 6, 7];
const giv = () => helGiv(kallkort('P2H1C1'));
const over = () => overlapp(kallkort('P2H1C1'));
const ut = () => markerUt(2);

/** En rörelse som får ändras hur som helst, också till det som typen förbjuder. */
type Fri = { [falt: string]: any };
/** Bristerna när en giltig rörelse har ändrats. */
function efter(rorelse: Rorelse, andra: (r: Fri) => void): readonly string[] {
  assert.deepEqual(provaRorelse(rorelse), []);
  const r: Fri = structuredClone(rorelse);
  andra(r);
  return provaRorelse(r);
}

/** Markern in, gjord för hand här så att provet inte lutar sig mot harled.ts. */
function markerIn(): Rorelse {
  const r = ut();
  const frames = r.spar.frames.toReversed();
  return {
    ...r, riktning: 'in', landning: frames.length - 1 - r.landning!, spar: { ...r.spar, frames },
    gjordUr: { rorelse: r.id, version: 1, satt: 'baklänges' },
  };
}

test('en giltig rörelse av varje sort godkänns, på alla platser', () => {
  for (const plats of PLATSER) {
    for (const hand of [1, 2] as const) {
      const kalla = kallkort(`P${plats}H${hand}C1`);
      assert.deepEqual(provaRorelse(helGiv(kalla)), []);
      assert.deepEqual(provaRorelse(overlapp(kalla)), []);
    }
    assert.deepEqual(provaRorelse(markerUt(plats)), []);
  }
  assert.deepEqual(provaRorelse(helGiv(kallkort('DC3'))), []);
  assert.deepEqual(provaRorelse(markerIn()), []);
  // En vila: inget kort, ingen riktning och ingen landning.
  assert.deepEqual(provaRorelse({ ...ut(), handling: 'vila', plats: null, riktning: null, landning: null }), []);
  assert.deepEqual(provaRorelse(JSON.parse(JSON.stringify(giv()))), []);
});

test('provspåren går att lita på: armarna har fasta längder och rörelsen slutar där den började', () => {
  const avstand = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]!));
  for (const plats of PLATSER) {
    const kalla = kallkort(`P${plats}H1C1`);
    for (const { spar, landning } of [helGiv(kalla), overlapp(kalla), markerUt(plats)]) {
      const [forsta, sista] = [spar.frames[0]!, spar.frames.at(-1)!];
      for (const { R, L } of spar.frames) {
        for (const { s, e, w } of [R, L]) {
          assert.ok(Math.abs(avstand(s, e) - 0.27) < 1e-5);
          assert.ok(Math.abs(avstand(e, w) - 0.262) < 1e-5);
        }
        assert.ok(Math.abs(avstand(R.s, L.s) - avstand(forsta.R.s, forsta.L.s)) < 1e-5);
      }
      assert.deepEqual([sista.R, sista.L, sista.g], [forsta.R, forsta.L, forsta.g]);
      // Landningen är den första rutan där det ligger, inte någon senare.
      const lage = (n: number) => (spar.frames[n]!.bord?.[0] ?? spar.frames[n]!.card!).c;
      assert.ok(avstand(lage(landning! - 1), lage(landning!)) > 0.0001);
    }
    // Överlappet slutar i exakt det handbyte där det började, också med kortet.
    const { frames } = overlapp(kalla).spar;
    assert.deepEqual(frames.at(-1), frames[0]);
    assert.deepEqual(frames[0], helGiv(kalla).spar.frames[helGiv(kalla).handbyte!]);
  }
});

test('varje fält krävs och prövas för sig', () => {
  const brister: Readonly<Record<string, readonly [fel: unknown, brist: string]>> = {
    id: ['P2 Kort 1', 'Rörelsen: id ska vara 1 till 80 små bokstäver a till z, siffror och bindestreck.'],
    version: [0, 'Rörelsen: versionen ska vara ett heltal från 1.'],
    namn: ['', 'Rörelsen: namnet saknas.'],
    handling: ['h'.repeat(81), 'Rörelsen: handlingen får ha högst 80 tecken.'],
    plats: [8, 'Rörelsen: platsen ska vara ett heltal från 1 till 7.'],
    hand: [5, 'Rörelsen: handen ska vara ett heltal från 1 till 4.'],
    kort: [0, 'Rörelsen: kortets nummer ska vara ett heltal från 1 till 99.'],
    riktning: ['hem', 'Rörelsen: riktningen ska vara ut, in eller tom.'],
    bordsform: [' ', 'Rörelsen: bordets form saknas.'],
    bilderPerSekund: [29.97, 'Rörelsen: antalet bilder per sekund ska vara ett heltal från 1 till 240.'],
    landning: [44.5, 'Rörelsen: landningens ruta ska vara ett rutnummer från 0.'],
    handbyte: [-1, 'Rörelsen: handbytets ruta ska vara ett rutnummer från 0.'],
    fran: ['A2.3', 'Ankaret i början saknas eller har fel form.'],
    till: [null, 'Ankaret i slutet saknas eller har fel form.'],
    gjordUr: ['prov', 'Ursprunget saknas eller har fel form.'],
    spar: [[], 'Spåret saknas eller har fel form.'],
  };
  assert.deepEqual(Object.keys(brister).toSorted(), Object.keys(giv()).toSorted());
  for (const [falt, [fel, brist]] of Object.entries(brister)) {
    assert.deepEqual(efter(giv(), (r) => { r[falt] = fel; }), [brist], falt);
    assert.equal(efter(giv(), (r) => { delete r[falt]; }).length, 1, `${falt} saknas`);
  }
  assert.deepEqual(efter(giv(), (r) => { r.person = 'x'; }), ['Rörelsen: "person" får inte finnas här.']);
  for (const v of [undefined, null, 'giv', 1, [giv()]]) assert.deepEqual(provaRorelse(v), ['Rörelsen saknas eller har fel form.']);
});

test('ankare har namn och version, och ursprunget pekar på en källa', () => {
  assert.deepEqual(efter(giv(), (r) => { r.fran.version = ''; }), ['Ankaret i början: versionen saknas.']);
  assert.deepEqual(efter(giv(), (r) => { delete r.till.namn; }), ['Ankaret i slutet: namnet saknas.']);
  const ursprung = { rorelse: 'prov-1', version: 1, satt: 'flyttat kort' };
  assert.deepEqual(efter(giv(), (r) => { r.gjordUr = ursprung; }), []);
  assert.deepEqual(efter(giv(), (r) => { r.gjordUr = { ...ursprung, satt: 'spegling' }; }), ['Ursprunget: sättet ska vara flyttat kort, baklänges eller justerad.']);
  assert.deepEqual(efter(giv(), (r) => { r.gjordUr = { ...ursprung, rorelse: '' }; }).length, 1);
  assert.deepEqual(efter(giv(), (r) => { r.gjordUr = { ...ursprung, version: null }; }), ['Ursprunget: källans version ska vara ett heltal från 1.']);
});

/** Rörelsen med ett recept: en hand, en armbåge och en blick. Rutorna är desamma, för kontrollen räknar inte om dem. */
function justerad(rorelse = giv()): Rorelse {
  const andringar: readonly Andring[] = [
    { del: 'hand', sida: 'R', tid: 1.1, varar: 0.3, flytt: [0, 0.02, -0.01], huvud: false },
    { del: 'armbage', sida: 'L', tid: 0, varar: 0.5, flytt: [0.01, 0, 0], huvud: false },
    { del: 'blick', sida: null, tid: 1.5, varar: 0.2, flytt: [0, 0.1, 0], huvud: true },
  ];
  return { ...rorelse, gjordUr: { rorelse: rorelse.id, version: 1, satt: 'justerad', andringar } };
}

test('en justerad rörelse bär sitt recept, också genom en fil', () => {
  assert.deepEqual(provaRorelse(justerad()), []);
  assert.deepEqual(provaRorelse(JSON.parse(JSON.stringify(justerad()))), []);
  assert.deepEqual(efter(justerad(), (r) => { r.gjordUr.andringar[2].huvud = false; }), []);
  assert.deepEqual(efter(justerad(), (r) => { r.gjordUr.andringar[0].sida = 'L'; }), []);
});

test('ett brutet recept nekas med ändringens nummer', () => {
  const HUVUDET = 'valet för huvudet ska vara nej för en hand eller en armbåge.';
  const fall: readonly (readonly [nr: number, andra: (a: Fri) => void, brist: string])[] = [
    [1, (a) => { a.del = 'fot'; }, 'delen ska vara hand, armbage eller blick.'],
    [1, (a) => { a.sida = null; }, 'sidan ska vara R eller L.'],
    [2, (a) => { a.sida = 'H'; }, 'sidan ska vara R eller L.'],
    [3, (a) => { a.sida = 'R'; }, 'sidan ska vara tom för blicken.'],
    [3, (a) => { delete a.sida; }, 'sidan ska vara tom för blicken.'],
    [1, (a) => { a.tid = -0.01; }, 'tiden ska vara ett tal från 0.'],
    [1, (a) => { a.tid = '1'; }, 'tiden ska vara ett tal från 0.'],
    [2, (a) => { a.tid = NaN; }, 'tiden ska vara ett tal från 0.'],
    [2, (a) => { a.varar = 0; }, 'längden ska vara ett tal över 0.'],
    [3, (a) => { a.varar = Infinity; }, 'längden ska vara ett tal över 0.'],
    [1, (a) => { a.flytt = [0, 0]; }, 'flytten ska vara tre tal.'],
    [3, (a) => { a.flytt[1] = null; }, 'flytten ska vara tre tal.'],
    [1, (a) => { a.huvud = true; }, HUVUDET],
    [2, (a) => { a.huvud = true; }, HUVUDET],
    [2, (a) => { delete a.huvud; }, HUVUDET],
    [3, (a) => { a.huvud = 1; }, 'valet för huvudet ska vara ja eller nej.'],
    [2, (a) => { a.person = 'x'; }, '"person" får inte finnas här.'],
  ];
  for (const [nr, andra, brist] of fall) {
    assert.deepEqual(efter(justerad(), (r) => andra(r.gjordUr.andringar[nr - 1])), [`Ändring ${nr}: ${brist}`]);
  }
  assert.deepEqual(efter(justerad(), (r) => { r.gjordUr.andringar[1] = 'hand'; }), ['Ändring 2 saknas eller har fel form.']);
  assert.deepEqual(efter(justerad(), (r) => { delete r.gjordUr.andringar[1]; }), ['Ändring 2 saknas eller har fel form.']);
  for (const andringar of [undefined, null, [], {}]) {
    assert.deepEqual(efter(justerad(), (r) => { r.gjordUr.andringar = andringar; }), ['Ursprunget: receptet ska ha minst en ändring.']);
  }
  assert.deepEqual(efter(justerad(), (r) => { r.gjordUr.version = 0; }), ['Ursprunget: källans version ska vara ett heltal från 1.']);
  assert.deepEqual(efter(justerad(), (r) => { r.gjordUr.person = 'x'; }), ['Ursprunget: "person" får inte finnas här.']);
});

test('en ändring ligger senast på sista rutan, också i en rörelse utan landning', () => {
  const vila: Rorelse = { ...ut(), handling: 'vila', plats: null, riktning: null, landning: null };
  for (const rorelse of [justerad(), justerad(vila)]) {
    const sist = (rorelse.spar.frames.length - 1) / rorelse.bilderPerSekund;
    assert.deepEqual(efter(rorelse, (r) => { r.gjordUr.andringar[2].tid = sist; }), []);
    assert.deepEqual(efter(rorelse, (r) => { r.gjordUr.andringar[2].tid = sist + 0.001; }), ['Ändring 3: tiden är efter rörelsens sista ruta.']);
  }
});

test('receptet hör bara till en justerad rörelse', () => {
  for (const satt of ['flyttat kort', 'baklänges']) {
    assert.deepEqual(efter(justerad(), (r) => { r.gjordUr.satt = satt; }), ['Ursprunget: "andringar" får inte finnas här.'], satt);
  }
});

test('en trasig ruta nekas med rutans nummer', () => {
  const fall: readonly (readonly [andra: (ruta: Fri) => void, brist: string])[] = [
    [(f) => { delete f.R; }, 'höger arm saknas eller har fel form.'],
    [(f) => { f.L.p.pop(); }, 'vänster arm: handen ska ha 21 punkter men har 20.'],
    [(f) => { f.R.p[8] = [0, 0]; }, 'höger arm: handen har en punkt som inte är tre tal.'],
    [(f) => { delete f.R.p[8]; }, 'höger arm: handen har en punkt som inte är tre tal.'],
    [(f) => { f.R.e[1] = NaN; }, 'höger arm: armbågen ska vara tre tal.'],
    [(f) => { f.L.w[2] = Infinity; }, 'vänster arm: handleden ska vara tre tal.'],
    [(f) => { delete f.L.s; }, 'vänster arm: axeln ska vara tre tal.'],
    [(f) => { delete f.h; }, 'rutan: huvudet ska vara tre tal.'],
    [(f) => { f.g = '0,0,0'; }, 'rutan: blicken ska vara tre tal.'],
    [(f) => { f.hv = null; }, 'rutan: huvudets riktning ska vara tre tal.'],
    [(f) => { f.ht = 'rakt'; }, 'rutan: huvudets lutning ska vara ett tal.'],
    [(f) => { f.a = { leende: null }; }, 'rutan: ansiktet ska bara ha tal.'],
    [(f) => { f.card.c = [1, 2, null]; }, 'kortet: mitten ska vara tre tal.'],
    [(f) => { f.card.b = [0, 0, 0]; }, 'kortet: böjningen ska vara två tal.'],
    [(f) => { f.card.id = 'x'; }, 'kortet: "id" får inte finnas här.'],
    [(f) => { f.bord = {}; }, 'sakerna på bordet ska vara en lista.'],
    [(f) => { f.bord = [{ slag: 'marker', c: [0, 0, 0] }]; }, 'saken på bordet: antalet ska vara ett tal.'],
    [(f) => { f.samla = 1; }, 'rutan: "samla" får inte finnas här.'],
  ];
  for (const [andra, brist] of fall) assert.deepEqual(efter(giv(), (r) => andra(r.spar.frames[5])), [`Ruta 5: ${brist}`]);
  assert.deepEqual(efter(giv(), (r) => { r.spar.frames[3] = null; }), ['Ruta 3: rutan saknas eller har fel form.']);
  assert.deepEqual(efter(giv(), (r) => { delete r.spar.frames[3]; }), ['Ruta 3: rutan saknas eller har fel form.']);
});

test('armens stöd mot kanten och kortets tre grepp är valfria tal', () => {
  const FALT = [
    ['R', 'kantstod', 'höger arm: stödet mot kortets kant'],
    ['L', 'kantstod', 'vänster arm: stödet mot kortets kant'],
    ['card', 'oppningsgrepp', 'kortet: greppet i vändningen'],
    ['card', 'tumgrepp', 'kortet: tummens grepp i vändningen'],
    ['card', 'langgrepp', 'kortet: långfingrets grepp i vändningen'],
  ] as const;
  assert.deepEqual(efter(giv(), (r) => { for (const [del, falt] of FALT) r.spar.frames[5][del][falt] = 0; }), []);
  for (const [del, falt, ord] of FALT) {
    assert.deepEqual(efter(giv(), (r) => { r.spar.frames[5][del][falt] = 0.5; }), [], falt);
    for (const fel of ['0.5', null, NaN]) {
      assert.deepEqual(efter(giv(), (r) => { r.spar.frames[5][del][falt] = fel; }), [`Ruta 5: ${ord} ska vara ett tal.`], falt);
    }
  }
});

test('den mjuka öppningen är ett valfritt ja eller nej, och provfack nekas som alla andra fält', () => {
  for (const varde of [true, false]) {
    const med = structuredClone(giv());
    med.spar.frames[5]!.mjukOppning = varde;
    assert.deepEqual([provaRorelse(med), provaRorelse(JSON.parse(JSON.stringify(med)))], [[], []]);
  }
  for (const fel of ['ja', 1, null]) {
    assert.deepEqual(efter(giv(), (r) => { r.spar.frames[5].mjukOppning = fel; }), ['Ruta 5: rutan: den mjuka öppningen ska vara ja eller nej.']);
  }
  assert.deepEqual(efter(giv(), (r) => { r.spar.frames[5].provfack = true; }), ['Ruta 5: rutan: "provfack" får inte finnas här.']);
});

test('en delning får säga vilken hand kortet tas från, och ingen annan rörelse', () => {
  const delad = (hand: unknown, franHand?: unknown) => (r: Fri): void => { Object.assign(r, { handling: 'dela', hand, ...(franHand === undefined ? {} : { franHand }) }); };
  for (const [hand, franHand] of [[2], [3], [2, 1], [3, 1], [3, 2], [4, 1], [4, 2], [4, 3]]) assert.deepEqual(efter(giv(), delad(hand, franHand)), [], `${hand} ${franHand}`);
  const LAGRE = ['Rörelsen: handen som kortet tas från ska vara lägre än handen som får det.'];
  for (const [hand, franHand] of [[2, 2], [2, 3], [3, 3], [1, 1], [null, 1]]) assert.deepEqual(efter(giv(), delad(hand, franHand)), LAGRE, `${hand} ${franHand}`);
  for (const franHand of [0, 4, 1.5, '1', null]) {
    assert.deepEqual(efter(giv(), delad(4, franHand)), ['Rörelsen: handen som kortet tas från ska vara ett heltal från 1 till 3.'], String(franHand));
  }
  assert.deepEqual(efter(giv(), (r) => { Object.assign(r, { hand: 3, franHand: 1 }); }), ['Rörelsen: bara en delning tar kortet från en annan hand.']);
});

test('samma fel i alla rutor blir en enda brist', () => {
  const antal = giv().spar.frames.length;
  assert.deepEqual(efter(giv(), (r) => { for (const f of r.spar.frames) f.L.p.pop(); }), [
    `Ruta 0 och ${antal - 1} till: vänster arm: handen ska ha 21 punkter men har 20.`,
  ]);
});

test('spårets egna fält prövas', () => {
  assert.deepEqual(efter(giv(), (r) => { r.spar.hip = [0, 0]; }), ['Spåret: höften ska vara tre tal.']);
  for (const frames of [undefined, [], [giv().spar.frames[0]]]) {
    assert.deepEqual(efter(giv(), (r) => { r.spar.frames = frames; }), ['Spåret: det ska ha minst två rutor.']);
  }
  assert.deepEqual(efter(giv(), (r) => { r.spar.about = 'x'; }), ['Spåret: "about" får inte finnas här.']);
  assert.deepEqual(efter(giv(), (r) => { r.spar.leavesShoe = r.spar.frames.length; }), ['Spåret: rutan där kortet lämnar skon finns inte i spåret.']);
  assert.deepEqual(efter(giv(), (r) => { r.spar.synligt = r.spar.frames.map(() => true); }), []);
  assert.deepEqual(efter(giv(), (r) => { r.spar.synligt = [true]; }), ['Spåret: listan över när kortet syns har inte lika många rutor som spåret.']);
  assert.deepEqual(efter(giv(), (r) => { r.spar.synligt = [1]; }), ['Spåret: listan över när kortet syns ska vara ja eller nej för varje ruta.']);
});

test('ett dolt kort efter landningen avgör aldrig om rörelsen godtas', () => {
  /** Rutan `dold` räknat från landningen syns inte, och har kortet `card`. */
  const dolj = (r: Fri, dold: number, card: (lagt: Fri) => Fri | null) => {
    r.spar.synligt = r.spar.frames.map((_: unknown, n: number) => n !== r.landning + dold);
    r.spar.frames[r.landning + dold].card = card(structuredClone(r.spar.frames[r.landning].card));
  };
  const bredvid = (meter: number) => (lagt: Fri) => ({ ...lagt, c: [lagt.c[0] + meter, lagt.c[1], lagt.c[2]] });
  for (const card of [bredvid(0.01), bredvid(0.2), () => null]) {
    assert.deepEqual(efter(giv(), (r) => dolj(r, 2, card)), []);
    // Ett synligt kort som rör sig efter den dolda rutan nekas som förut.
    assert.deepEqual(
      efter(giv(), (r) => {
        dolj(r, 2, card);
        r.spar.frames[r.landning + 4].card.c[0] += 0.01;
      }),
      [`Ruta ${giv().landning! + 4}: kortet rör sig efter landningen.`],
    );
    assert.deepEqual(efter(giv(), (r) => dolj(r, 0, card)), ['Rörelsen: inget kort finns i landningens ruta.']);
  }
});

test('rutorna kommer i ordning', () => {
  const FORE = 'Rörelsen: handbytet ska komma före landningen.';
  assert.deepEqual(efter(giv(), (r) => { r.handbyte = r.landning; }), [FORE]);
  assert.deepEqual(efter(giv(), (r) => { r.handbyte = r.landning - 1; }), []);
  assert.deepEqual(efter(giv(), (r) => { r.handbyte = null; }), ['Rörelsen: en hel giv till en plats kräver handbytets ruta.']);
  // Dealerns kort 2 läggs av vänster hand och byter aldrig hand.
  assert.deepEqual(efter(helGiv(kallkort('DC2')), (r) => { r.handbyte = null; }), []);
  assert.deepEqual(efter(giv(), (r) => { r.landning = null; delete r.spar.rests; }), [FORE]);
  assert.deepEqual(efter(over(), (r) => { r.landning = r.spar.rests = r.spar.frames.length; }), ['Rörelsen: landningen finns inte i spåret.']);
  const SAMMA = 'Spåret: rutan där kortet ligger är inte samma ruta som landningen.';
  assert.deepEqual(efter(giv(), (r) => { r.spar.rests += 1; }), [SAMMA]);
  assert.deepEqual(efter(over(), (r) => { r.landning = null; }), [SAMMA]);
  assert.deepEqual(efter(giv(), (r) => { delete r.spar.rests; }), []);
  assert.deepEqual(efter(giv(), (r) => { r.plats = null; }), ['Rörelsen: en hand kräver en plats.']);
  assert.deepEqual(efter(giv(), (r) => { r.kort = null; }), ['Rörelsen: en landning kräver ett kort eller en riktning.']);
});

test('kortet ligger stilla från landningen till slutet eller nästa kort', () => {
  const landar = giv().landning!;
  const sista = giv().spar.frames.length - 1;
  for (const n of [landar + 1, sista]) {
    const ROR = [`Ruta ${n}: kortet rör sig efter landningen.`];
    assert.deepEqual(efter(giv(), (r) => { r.spar.frames[n].card.c[0] += 0.001; }), ROR);
    assert.deepEqual(efter(giv(), (r) => { r.spar.frames[n].card.l = [0, 0, 1]; }), ROR);
    assert.deepEqual(efter(giv(), (r) => { r.spar.frames[n].card.n = [0, -1, 0]; }), ROR);
    assert.deepEqual(efter(giv(), (r) => { r.spar.frames[n].card = null; }), [`Ruta ${n}: kortet saknas efter landningen.`]);
  }
  // Landningen satt för tidigt: kortet är fortfarande på väg.
  assert.deepEqual(efter(giv(), (r) => { r.landning = r.spar.rests = landar - 3; }), [`Ruta ${landar - 2}: kortet rör sig efter landningen.`]);
  assert.deepEqual(efter(giv(), (r) => { delete r.spar.frames[landar].card; }), ['Rörelsen: inget kort finns i landningens ruta.']);
  // I överlappet får nästa kort röra sig fritt, men inte det lagda.
  assert.deepEqual(efter(over(), (r) => { r.spar.frames.at(-2).card.c[0] += 0.02; }), []);
  assert.deepEqual(efter(over(), (r) => { r.spar.frames[r.landning + 1].card.c[2] += 0.02; }).length, 1);
});

test('markern ligger kvar efter landningen när den går ut, och fram till sin ruta när den går in', () => {
  const borta = (n: number) => [`Ruta ${n}: det som ligger på bordet är inte kvar på sin plats.`];
  const [u, i] = [ut().landning!, markerIn().landning!];
  assert.deepEqual(efter(ut(), (r) => { r.spar.frames[u + 2].bord[0].c[0] += 0.001; }), borta(u + 2));
  assert.deepEqual(efter(ut(), (r) => { delete r.spar.frames.at(-1).bord; }), borta(ut().spar.frames.length - 1));
  assert.deepEqual(efter(ut(), (r) => { r.spar.frames[u + 1].bord[0].antal = 2; }), borta(u + 1));
  assert.deepEqual(efter(ut(), (r) => { r.spar.frames[u].bord = []; }), ['Rörelsen: inget ligger på bordet i landningens ruta.']);
  assert.deepEqual(efter(markerIn(), (r) => { r.spar.frames[0].bord[0].c[2] -= 0.001; }), borta(0));
  // Efter sin ruta är markern på väg in, och då är rutorna fria.
  assert.deepEqual(efter(markerIn(), (r) => { delete r.spar.frames[i + 1].bord; }), []);
  assert.deepEqual(efter(markerIn(), (r) => { r.riktning = 'ut'; }), borta(i + 1));
});
