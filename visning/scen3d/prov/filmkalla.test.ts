// Hämtningen i huvudet, med ett påhittat videoelement och egen klocka. Att filmen verkligen syns prövas i en webbläsare.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { videohuvud } from '../filmkalla.ts';
import type { Filmhuvud, Filmklipp } from '../typer.ts';

const klipp = (adress: string): Filmklipp => ({
  adress,
  bilderPerSekund: 20,
  bild: { bredd: 16, hojd: 9 },
  utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 },
  genomskinlighet: 'gron',
});

/** Ett videoelement som läser sin fil och söker genast. */
class Video extends EventTarget {
  #fil = '';
  #tid = 0;
  readonly seeking = false;
  get src(): string {
    return this.#fil;
  }
  set src(fil: string) {
    this.#fil = fil;
    queueMicrotask(() => this.dispatchEvent(new Event('loadeddata')));
  }
  get currentTime(): number {
    return this.#tid;
  }
  set currentTime(tid: number) {
    this.#tid = tid;
    queueMicrotask(() => this.dispatchEvent(new Event('seeked')));
  }
  removeAttribute(): void {
    this.#fil = '';
  }
  pause(): void {}
  load(): void {}
}

/** Två huvuden som delar lager. Provet svarar själv på varje hämtning, eller låter den hänga. */
function uppstallning(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const forra = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new Video() } });
  t.after(() => {
    if (forra) Object.defineProperty(globalThis, 'document', forra);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  /** Adresserna i minnet som inte har lämnats tillbaka. */
  const iMinnet = new Set<string>();
  let skapade = 0;
  t.mock.method(URL, 'createObjectURL', () => {
    const adress = `blob:${++skapade}`;
    iMinnet.add(adress);
    return adress;
  });
  t.mock.method(URL, 'revokeObjectURL', (adress: string) => iMinnet.delete(adress));

  const hamtningar: { adress: string; svara(): void; neka(): void }[] = [];
  const hamta = (adress: string): Promise<Blob> =>
    new Promise((klart, neka) => {
      hamtningar.push({ adress, svara: () => klart(new Blob([adress])), neka: () => neka(new Error('trasig')) });
    });
  const huvuden = [videohuvud(hamta), videohuvud(hamta)] as const;
  /** Klockan går, och allt som väntar på den hinner fram. */
  const ga = async (sekunder: number): Promise<void> => {
    t.mock.timers.tick(sekunder * 1000);
    await new Promise(setImmediate);
  };
  /** Läget för en laddning: null medan den väntar. */
  const ladda = (huvud: Filmhuvud, adress: string, ruta = 0): { klar: boolean | null } => {
    const laddning: { klar: boolean | null } = { klar: null };
    Promise.resolve(huvud.ladda(klipp(adress), ruta)).then(
      () => (laddning.klar = true),
      () => (laddning.klar = false),
    );
    return laddning;
  };
  const slapp = (): void => {
    for (const huvud of huvuden) huvud.slapp();
  };
  return { huvuden, hamtningar, iMinnet, ga, ladda, slapp, skapade: () => skapade };
}

test('en hämtning som aldrig svarar spärrar inte nästa försök, som får fram filmen', async (t) => {
  const { huvuden: [huvud], hamtningar, iMinnet, ga, ladda, slapp } = uppstallning(t);
  const forsta = ladda(huvud, 'a');
  await ga(14.9);
  assert.equal(forsta.klar, null);
  await ga(0.2);
  assert.equal(forsta.klar, false);
  const andra = ladda(huvud, 'a', 7);
  assert.equal(hamtningar.length, 2);
  hamtningar[1]!.svara();
  await ga(0);
  assert.deepEqual([andra.klar, huvud.ruta()], [true, 7]);
  slapp();
  await ga(0);
  assert.equal(iMinnet.size, 0);
});

test('en film som hämtades i förväg och hänger hämtas om när den ska visas, men inte medan den är ny', async (t) => {
  const { huvuden: [huvud, andra], hamtningar, ga, ladda, slapp } = uppstallning(t);
  huvud.hamta!(klipp('a'));
  await ga(3);
  // Kön hinner ge upp efter 3 s, långt före huvudets egen gräns.
  const avbruten = ladda(huvud, 'a');
  await ga(3);
  ladda(huvud, 'b');
  await ga(0);
  assert.deepEqual([avbruten.klar, hamtningar.map(({ adress }) => adress)], [false, ['a', 'b']]);
  await ga(10);
  const sen = ladda(andra, 'a');
  huvud.hamta!(klipp('a'));
  assert.deepEqual(hamtningar.map(({ adress }) => adress), ['a', 'b', 'a']);
  hamtningar[2]!.svara();
  await ga(0);
  assert.equal(sen.klar, true);
  slapp();
});

test('två som väntar delar en hämtning, och när den ena avbryts får den andra ändå filmen', async (t) => {
  for (const avbryt of ['ny film', 'stängs'] as const) {
    await t.test(avbryt, async (t2) => {
      const { huvuden: [ena, andra], hamtningar, iMinnet, ga, ladda, slapp } = uppstallning(t2);
      const bort = ladda(ena, 'a');
      const kvar = ladda(andra, 'a', 3);
      await ga(1);
      if (avbryt === 'stängs') ena.slapp();
      else ladda(ena, 'b');
      await ga(1);
      assert.deepEqual([bort.klar, kvar.klar], [false, null]);
      hamtningar[0]!.svara();
      await ga(0);
      assert.deepEqual([kvar.klar, andra.ruta()], [true, 3]);
      assert.equal(hamtningar.filter(({ adress }) => adress === 'a').length, 1);
      // Hämtad en gång finns den kvar, hur lång tid som än går.
      await ga(60);
      const igen = ladda(andra, 'a', 5);
      await ga(0);
      assert.deepEqual([igen.klar, hamtningar.filter(({ adress }) => adress === 'a').length], [true, 1]);
      slapp();
      await ga(0);
      assert.equal(iMinnet.size, 0);
    });
  }
});

test('en långsam film som kommer efter tidsgränsen sparas till nästa gång', async (t) => {
  const { huvuden: [huvud], hamtningar, ga, ladda, slapp } = uppstallning(t);
  const forsta = ladda(huvud, 'a');
  await ga(20);
  assert.equal(forsta.klar, false);
  hamtningar[0]!.svara();
  await ga(5);
  const andra = ladda(huvud, 'a');
  await ga(0);
  assert.deepEqual([andra.klar, hamtningar.length], [true, 1]);
  slapp();
});

test('av två hämtningar gäller den som svarar först, för alla som väntar, och den andra lämnar inget efter sig', async (t) => {
  for (const forst of [0, 1] as const) {
    await t.test(`hämtning ${forst + 1} svarar först`, async (t2) => {
      const { huvuden: [ena, andra], hamtningar, iMinnet, ga, ladda, slapp, skapade } = uppstallning(t2);
      ena.hamta!(klipp('a'));
      await ga(9);
      const tidig = ladda(ena, 'a');
      await ga(2);
      const sen = ladda(andra, 'a');
      assert.equal(hamtningar.length, 2);
      hamtningar[forst]!.svara();
      await ga(0);
      assert.deepEqual([tidig.klar, sen.klar], [true, true]);
      // Den andra svarar för sent, först när filmen redan visas.
      hamtningar[1 - forst]!.svara();
      await ga(20);
      const igen = ladda(ena, 'a', 2);
      await ga(0);
      assert.deepEqual([igen.klar, hamtningar.length, skapade()], [true, 2, 1]);
      slapp();
      await ga(0);
      assert.equal(iMinnet.size, 0);
    });
  }
});

test('ett gammalt försök som går fel rör inte det nya, och när det nya går fel går det att göra om', async (t) => {
  const { huvuden: [huvud], hamtningar, iMinnet, ga, ladda, slapp, skapade } = uppstallning(t);
  ladda(huvud, 'a');
  await ga(16);
  const andra = ladda(huvud, 'a');
  hamtningar[0]!.neka();
  await ga(1);
  assert.equal(andra.klar, null);
  huvud.hamta!(klipp('a'));
  assert.equal(hamtningar.length, 2, 'det nya försöket finns kvar i lagret');
  hamtningar[1]!.neka();
  await ga(0);
  assert.equal(andra.klar, false);
  const tredje = ladda(huvud, 'a');
  assert.equal(hamtningar.length, 3);
  hamtningar[2]!.svara();
  await ga(0);
  assert.deepEqual([tredje.klar, skapade()], [true, 1]);
  slapp();
  await ga(0);
  assert.equal(iMinnet.size, 0);
});

test('ett svar som kommer när båda huvudena är stängda blir inte kvar i minnet', async (t) => {
  const { huvuden: [huvud], hamtningar, iMinnet, ga, ladda, slapp } = uppstallning(t);
  ladda(huvud, 'a');
  await ga(16);
  ladda(huvud, 'a');
  slapp();
  assert.equal(hamtningar.length, 2);
  hamtningar[0]!.svara();
  hamtningar[1]!.svara();
  await ga(0);
  assert.deepEqual([hamtningar.length, iMinnet.size], [2, 0]);
});

test('när det sista huvudet stängs bryts varje hämtning som är kvar, men inte när det första stängs', async (t) => {
  const { ga, ladda } = uppstallning(t);
  const signaler: AbortSignal[] = [];
  t.mock.method(globalThis, 'fetch', (_: string, { signal }: { signal: AbortSignal }) => {
    signaler.push(signal);
    return new Promise((_klart, neka) => signal.addEventListener('abort', () => neka(signal.reason)));
  });
  const brutna = (): boolean[] => signaler.map(({ aborted }) => aborted);
  const [ena, andra] = [videohuvud(), videohuvud()];
  ena.hamta!(klipp('a'));
  await ga(11);
  // Den första hänger, så en till börjar.
  const laddningar = [ladda(ena, 'a'), ladda(andra, 'a')];
  ena.slapp();
  ena.slapp();
  await ga(0);
  assert.deepEqual([brutna(), laddningar.map(({ klar }) => klar)], [[false, false], [false, null]]);
  andra.slapp();
  await ga(0);
  assert.deepEqual([brutna(), laddningar.map(({ klar }) => klar)], [[true, true], [false, false]]);
  // Ett nytt huvud börjar om med en egen hämtning.
  const nytt = videohuvud();
  nytt.hamta!(klipp('a'));
  assert.deepEqual(brutna(), [true, true, false]);
  nytt.slapp();
  await ga(0);
});
