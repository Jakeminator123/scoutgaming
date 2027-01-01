// Filmdealern med den riktiga filmkön, påhittade huvuden och egen klocka. Skärmen går 60 bilder i sekunden.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning, KortId } from '@scout/innehall-bord/format';
import { type Filmdealerled, filmlandningar, type Filmrorelse, skapaFilmdealer } from '../filmdealer.ts';
import { kravLed, skapaFilmspelare } from '../filmspelare.ts';
import type { Bordsbild, Bordskort, Filmhuvud, Filmval, Uppspelare } from '../typer.ts';

const BILD = 1000 / 60;
const kort = (id: KortId): Bordskort => ({ id, motiv: { r: 'A', s: '♠' } });
/** Ett kort vars mitt ligger på `x`. */
const horn = (x: number): Fyrhorning => [[x, 0, 0], [x, 0, 0], [x, 0, 0], [x, 0, 0]];
/** 31 rutor, alltså en sekund. Kortet syns i handen till släppet i ruta 20, och i de fem sista rutorna syns nästa kort i skon. */
const filmen = (adress: string): Filmrorelse => ({
  klipp: { adress, bilderPerSekund: 30, bild: { bredd: 16, hojd: 9 }, utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 }, genomskinlighet: 'mask' },
  rutor: 31, slappruta: 20, spar: Array.from({ length: 31 }, (_, r) => (r >= 26 ? horn(5) : r >= 2 ? horn(Math.min(r, 20) / 20) : null)),
});
const led = (id: KortId | null, tidigast: number, film: Filmrorelse | null = null, tar: readonly KortId[] = []): Filmdealerled =>
  ({ film, lagger: id && kort(id), tar, tidigast });

/** Hur filmen går sönder. Utan något spelas den som den ska. */
type Fel = { ladda?: () => Promise<void>; stilla?: boolean; utanSkarm?: boolean };

function uppstallning(fel: Fel = {}) {
  let nu = 0;
  const ko = new Set<{ vid: number; gor: () => void }>();
  const bord: { bild: Bordsbild } = { bild: { kort: [] } };
  const lagda: { ids: string; vid: number }[] = [];
  const filmer: Filmval[] = [];
  let oppen: { tick(nu: number): void; stang(): void } | null = null;
  /** Ledet och rutan som syns i filmen. Null utan film. */
  let syns: readonly [number, number] | null = null;

  const lagg = (bild: Bordsbild): void => {
    const ids = bild.kort.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length, 'samma kort ligger två gånger');
    bord.bild = bild;
    if (ids.join(' ') !== lagda.at(-1)?.ids) lagda.push({ ids: ids.join(' '), vid: nu });
  };
  const huvud = (): Filmhuvud => {
    let [fran, start] = [0, null as number | null];
    const rutan = (): number => (start === null ? fran : fran + Math.floor(((nu - start) * 30) / 1000 + 0.01));
    return {
      bild: null,
      ladda(_, ruta) {
        [fran, start] = [ruta, null];
        return fel.ladda?.();
      },
      spela: () => void (start = nu),
      stanna: () => void ([fran, start] = [rutan(), null]),
      ruta: () => (fel.stilla ? null : rutan()),
      slapp() {},
    };
  };
  // Som startaFilm i index.ts, utan bild.
  const film: Uppspelare['film'] = (val) => {
    kravLed(val.led);
    oppen?.stang();
    filmer.push(val);
    let senast: Bordsbild | null = null;
    const spelare = skapaFilmspelare(val.led, [val.huvud(), val.huvud()], {
      framme: () => true,
      visa(nr, ledet, ruta) {
        if (nr !== null) syns = [ledet, ruta];
        const bild = val.kort(ledet, ruta);
        if (bild !== senast) lagg((senast = bild));
      },
      klar: () => val.klar?.(),
    });
    const { tick, stall, spela } = spelare;
    const stang = (): void => {
      spelare.stang();
      syns = null;
    };
    oppen = { tick, stang };
    return { redo: Promise.resolve(spelare.forbered()), spela, stall, stang };
  };
  const dealer = skapaFilmdealer({
    scen: { film, lagg }, huvud,
    efter(ms, gor) {
      const min = { vid: nu + ms, gor };
      ko.add(min);
      return () => void ko.delete(min);
    },
  });
  const ga = async (ms: number, vid = (): void => {}): Promise<void> => {
    for (const slut = nu + ms; nu < slut; ) {
      nu += BILD;
      for (const min of [...ko].toSorted((a, b) => a.vid - b.vid)) if (min.vid <= nu && ko.delete(min)) min.gor();
      if (!fel.utanSkarm) oppen?.tick(nu);
      vid();
      await new Promise(setImmediate);
    }
  };
  let klara = 0;
  return { dealer, bord, lagda, filmer, lagg, ga, ko, spela: (leden: readonly Filmdealerled[], fran: readonly Bordskort[] = []) => dealer.spela(leden, { bord: { kort: fran }, klar: () => klara++ }), klara: () => klara, syns: () => syns };
}

/** Ett kort före filmen, ett mellan två klipp, och två efter. Hon vänder också ett kort som redan ligger. */
const PLANEN = [
  led('P1H1C1', 500), led('P2H1C1', 1000, filmen('a')), led('P3H1C1', 9000), led('P4H1C1', 1500, filmen('b')), led('P5H1C1', 4000), led('DC1', 5000, null, ['DC1']), led(null, 5500),
];
const DOLT: Bordskort = { id: 'DC1', motiv: null };
const FOLJDEN = ['DC1', 'DC1 P1H1C1', 'DC1 P1H1C1 P2H1C1', 'DC1 P1H1C1 P2H1C1 P3H1C1', 'DC1 P1H1C1 P2H1C1 P3H1C1 P4H1C1', 'DC1 P1H1C1 P2H1C1 P3H1C1 P4H1C1 P5H1C1', 'P1H1C1 P2H1C1 P3H1C1 P4H1C1 P5H1C1 DC1'];

test('kort med och utan film kommer i planens ordning, kortet i handen ligger från släpprutan, och den sista bilden står kvar', async () => {
  const r = uppstallning();
  r.spela(PLANEN, [DOLT]);
  const rutor: number[] = [];
  const ihanden: string[] = [];
  await r.ga(7000, () => {
    rutor.push(r.dealer.ruta());
    const [los] = r.bord.bild.losa ?? [];
    if (los) ihanden.push(`${r.bord.bild.kort.length} ${los.horn[0][0] === 5 ? 'skon' : 'handen'} ${los.motiv ? 'framsidan' : 'baksidan'}`);
  });
  assert.deepEqual(r.lagda.map(({ ids }) => ids), FOLJDEN);
  // Utan film på sin tid, med film i släpprutan, och emellan när klippet före är slut.
  for (const [i, vid] of [500, 1000 + 667, 2000, 2000 + 667, 4000, 5000].entries()) assert.ok(Math.abs(r.lagda[i + 1]!.vid - vid) < 120, `${r.lagda[i + 1]!.ids}: ${r.lagda[i + 1]!.vid}`);
  // Ett enda anrop för båda klippen.
  assert.deepEqual(r.filmer.map(({ led: leden }) => leden.map(({ klipp: { adress }, forsta, sista }) => [adress, forsta, sista])), [[['a', 0, 30], ['b', 0, 30]]]);
  // Kortet ligger aldrig både i handen och på bordet. Nästa kort i skon läggs utan film, så det visar baksidan.
  assert.deepEqual([...new Set(ihanden)], ['2 handen framsidan', '3 skon baksidan', '4 handen framsidan', '5 skon baksidan', '6 skon baksidan']);
  assert.deepEqual([r.klara(), r.syns(), r.dealer.ruta()], [1, [1, 30], r.dealer.rutor() - 1]);
  // Rutan går framåt hela tiden, också medan korten läggs utan film.
  assert.ok(rutor.every((ruta, i) => ruta >= (rutor[i - 1] ?? 0)));
  for (let i = 60; i < rutor.length && rutor[i]! < r.dealer.rutor() - 1; i++) assert.ok(rutor[i]! > rutor[i - 60]!, `still i en sekund vid bild ${i}`);
  assert.deepEqual(filmlandningar(PLANEN).map((ruta) => ruta && Math.round(ruta)), [15, 50, 60, 80, 120, 150, null]);

  // Nästa steg har ingen film. Hon står kvar i samma bild medan korten läggs.
  r.spela([led('P1H1C2', 300)], r.bord.bild.kort);
  await r.ga(500);
  assert.deepEqual([r.klara(), r.syns(), r.filmer.length, r.lagda.at(-1)!.ids], [2, [1, 30], 1, `${FOLJDEN.at(-1)} P1H1C2`]);
});

test('ett huvud som aldrig visar en ruta, nekar, hänger eller saknar skärm ger samma kort på samma plats, och blir klart', async () => {
  const fel: Record<string, Fel> = {
    'ingen ruta': { stilla: true }, nekar: { ladda: () => Promise.reject(new Error('trasig')) }, hanger: { ladda: () => new Promise(() => {}) }, 'dold flik': { utanSkarm: true },
  };
  for (const [namn, ett] of Object.entries(fel)) {
    const r = uppstallning(ett);
    r.spela(PLANEN, [DOLT]);
    await r.ga(20_000);
    assert.equal(r.klara(), 1, namn);
    // Korten kan komma flera på en gång, men aldrig i en annan ordning och aldrig någon annanstans.
    assert.deepEqual(r.lagda.map(({ ids }) => FOLJDEN.indexOf(ids)).toSorted((a, b) => a - b), r.lagda.map(({ ids }) => FOLJDEN.indexOf(ids)), namn);
    assert.deepEqual(r.bord.bild.kort.map(({ id, motiv }) => [id, motiv?.r]), FOLJDEN.at(-1)!.split(' ').map((id) => [id, 'A']), namn);
    assert.equal(r.ko.size, 0, `${namn}: något väntar ännu`);
  }
});

test('stall till slutet lägger allt genast, före filmen, mitt i den och efter den, och det som kommer sent rör inga kort', async () => {
  for (const ms of [200, 1400, 2300, 3500]) {
    const svar = Promise.withResolvers<void>();
    // Den första gången har filmen inte ens hunnit visa sin första bild.
    let drojer = ms === 200;
    const r = uppstallning({ ladda: () => (drojer ? svar.promise : Promise.resolve()) });
    r.spela(PLANEN, [DOLT]);
    await r.ga(ms);
    drojer = true;
    r.dealer.stall(r.dealer.rutor() - 1);
    assert.equal(r.lagda.at(-1)!.ids, FOLJDEN.at(-1), `${ms} ms`);
    // Någon annan tömmer bordet innan filmen har ställt sig.
    r.lagg({ kort: [] });
    svar.resolve();
    await r.ga(9000);
    r.dealer.stang();
    assert.deepEqual([r.bord.bild, r.klara(), r.ko.size], [{ kort: [] }, 0, 0], `${ms} ms`);
    assert.equal(r.syns(), null);
  }
  // Stängs hon mitt i ligger allt som var på väg, och sedan händer inget mer.
  const r = uppstallning();
  r.spela(PLANEN, [DOLT]);
  await r.ga(1400);
  r.dealer.stang();
  r.dealer.spela(PLANEN);
  await r.ga(3000);
  assert.deepEqual([r.lagda.at(-1)!.ids, r.bord.bild.losa, r.klara(), r.filmer.length], [FOLJDEN.at(-1), undefined, 0, 1]);
});
