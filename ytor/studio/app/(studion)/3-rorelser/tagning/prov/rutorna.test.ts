import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filmhuvud, lasParet, rutanVid, type Rutbild, skapaFilmlasare, stillbilderna, type Video } from '../rutorna.ts';

/** Som Chrome: rutan som visas är den sista som har börjat, och webbläsaren säger bara till när en ny ruta visas. */
class Pahittad {
  muted = false;
  playsInline = false;
  preload = '';
  error: object | null = null;
  seeking = false;
  /** Så många gånger filmen har hämtats. */
  hamtad = 0;
  readonly sokt: number[] = [];
  readonly tyst: boolean;
  readonly forsta: number;
  readonly perRuta: number;
  readonly rutor: number;
  /** Så länge dröjer den första rutan, i ms. */
  readonly drojer: number;
  /** Så många hämtningar som bryts, räknat från den första. */
  readonly bryts: number;
  #tid = 0;
  #visas: number | null = null;
  #svara: ((nu: number, om: { mediaTime: number }) => void) | null = null;
  #sokte: () => void = () => {};
  #brots: () => void = () => {};
  #klocka: ReturnType<typeof setInterval> | undefined;

  constructor({ takt, rutor, forsta = 0, tyst = false, drojer = 1, bryts = 0 }: { takt: number; rutor: number; forsta?: number; tyst?: boolean; drojer?: number; bryts?: number }) {
    [this.perRuta, this.rutor, this.forsta, this.tyst, this.drojer, this.bryts] = [1 / takt, rutor, forsta, tyst, drojer, bryts];
  }
  /** Hämtar filmen från början, också när adressen är densamma. */
  set src(_adress: string) {
    this.hamtad++;
    [this.error, this.#visas, this.#tid] = [null, null, 0];
    if (this.hamtad > this.bryts) setTimeout(() => this.#visa(), this.drojer);
    else setTimeout(() => this.bryt(), 1);
  }
  bryt(): void {
    this.error = {};
    this.#brots();
  }
  get duration(): number {
    return this.forsta + this.rutor * this.perRuta;
  }
  get currentTime(): number {
    return this.#tid;
  }
  set currentTime(tid: number) {
    this.sokt.push(tid);
    this.#tid = tid;
    this.seeking = true;
    setTimeout(() => {
      this.seeking = false;
      this.#visa();
      this.#sokte();
    }, 1);
  }
  #visa(): void {
    const ruta = Math.min(this.rutor - 1, Math.max(0, Math.floor((this.#tid - this.forsta) / this.perRuta + 1e-9)));
    if (ruta === this.#visas || this.tyst) return;
    this.#visas = ruta;
    const svara = this.#svara;
    this.#svara = null;
    // Webbläsaren räknar i mikrosekunder.
    svara?.(0, { mediaTime: Math.round((this.forsta + ruta * this.perRuta) * 1e6) / 1e6 });
  }
  get visas(): number | null {
    return this.#visas;
  }
  addEventListener(namn: string, svara: () => void): void {
    if (namn === 'seeked') this.#sokte = svara;
    else this.#brots = svara;
  }
  requestVideoFrameCallback(svara: (nu: number, om: { mediaTime: number }) => void): number {
    this.#svara = svara;
    return 1;
  }
  play(): Promise<void> {
    this.#klocka = setInterval(() => {
      this.#tid += this.perRuta;
      this.#visa();
    }, 1);
    return Promise.resolve();
  }
  pause(): void {
    clearInterval(this.#klocka);
  }
  load(): void {}
  removeAttribute(): void {}
}
const oppna = (video: Pahittad, film: { rutor: number; takt: number }, langst = 10_000) => filmhuvud(video as unknown as Video, { adress: '/film', ...film }, langst);

test('rätt ruta ställs fram vid 24 och 29,97 bilder i sekunden, också sist i en lång film och när filmen inte börjar på noll', async () => {
  for (const [takt, sparad, forsta] of [[24, 24, 0], [30_000 / 1001, 30, 0], [24_000 / 1001, 24, 0.083]] as const) {
    const video = new Pahittad({ takt, rutor: 7000, forsta });
    const huvud = oppna(video, { rutor: 7000, takt: sparad });
    for (const ruta of [6999, 0, 3517, 3518, 3517, 6998, 1]) {
      assert.equal(await huvud.stall(ruta), true, `${takt}: ruta ${ruta}`);
      assert.equal(video.visas, ruta, `${takt}: ruta ${ruta}`);
    }
  }
});

test('en ruta som redan visas söks inte en gång till, för då säger webbläsaren inget', async () => {
  const video = new Pahittad({ takt: 24, rutor: 96 });
  const huvud = oppna(video, { rutor: 96, takt: 24 });
  assert.equal(await huvud.stall(50), true);
  const sokningar = video.sokt.length;
  assert.equal(await huvud.stall(50), true);
  assert.equal(video.sokt.length, sokningar);
});

test('går numret inte att bekräfta blir svaret nej, aldrig en annan ruta', async () => {
  const fall = {
    'en ruta för mycket i uppgiften': [new Pahittad({ takt: 24, rutor: 96 }), { rutor: 97, takt: 24 }],
    'en ruta för lite i uppgiften': [new Pahittad({ takt: 24, rutor: 96 }), { rutor: 95, takt: 24 }],
    'en annan takt': [new Pahittad({ takt: 25, rutor: 96 }), { rutor: 96, takt: 24 }],
    'en webbläsare som aldrig säger till': [new Pahittad({ takt: 24, rutor: 96, tyst: true }), { rutor: 96, takt: 24 }],
  } as const;
  for (const [vad, [video, film]] of Object.entries(fall)) {
    const huvud = oppna(video, film, 60);
    for (const ruta of [0, 48, 94]) assert.equal(await huvud.stall(ruta), false, vad);
  }
  const gammal = Object.assign(new Pahittad({ takt: 24, rutor: 96 }), { requestVideoFrameCallback: undefined });
  assert.equal(await oppna(gammal as unknown as Pahittad, { rutor: 96, takt: 24 }).stall(0), false);
  // En tid mitt emellan två rutor är ingen av dem.
  assert.equal(rutanVid({ forsta: 0, perRuta: 1 / 24 }, 47.5 / 24), null);
});

test('filmen spelar till rutan och stannar där, och en ny fråga avbryter den förra', async () => {
  const video = new Pahittad({ takt: 24, rutor: 96 });
  const huvud = oppna(video, { rutor: 96, takt: 24 });
  assert.equal(await huvud.stall(24), true);
  assert.equal(await huvud.spelaTill(47), true);
  assert.ok(video.visas! >= 47 && video.visas! <= 48, `stannade på ${video.visas}`);
  assert.equal(await huvud.stall(0), true);
  const forra = huvud.spelaTill(90);
  await new Promise((klar) => setTimeout(klar, 5));
  huvud.stanna();
  assert.equal(await forra, false);
  assert.ok(video.visas! < 90);
});

test('avbryts frågan medan filmen hämtas mäts den ändå, och nästa fråga får sitt svar', async () => {
  const video = new Pahittad({ takt: 24, rutor: 96, drojer: 20 });
  const huvud = oppna(video, { rutor: 96, takt: 24 });
  const forra = huvud.stall(10);
  await new Promise((klar) => setTimeout(klar, 2));
  huvud.stanna();
  assert.equal(await huvud.stall(48), true);
  assert.equal(video.visas, 48);
  assert.equal(await forra, false);
  assert.equal(video.hamtad, 1);
});

test('ett tillfälligt fel gäller inte för alltid: nästa fråga försöker igen, och en hämtning som bröts görs om en gång av sig själv', async () => {
  const sen = new Pahittad({ takt: 24, rutor: 96, drojer: 150 });
  const senHuvud = oppna(sen, { rutor: 96, takt: 24 }, 20);
  assert.equal(await senHuvud.stall(48), false);
  await new Promise((klar) => setTimeout(klar, 200));
  assert.equal(await senHuvud.stall(48), true);
  // Filmen var på väg, så den hämtas inte från början.
  assert.equal(sen.hamtad, 1);

  const bruten = new Pahittad({ takt: 24, rutor: 96, bryts: 1 });
  const brutetHuvud = oppna(bruten, { rutor: 96, takt: 24 });
  assert.equal(await brutetHuvud.stall(48), true);
  assert.equal(bruten.hamtad, 2);
  // Också när den bryts efter att den är mätt.
  bruten.bryt();
  assert.equal(await brutetHuvud.stall(12), true);
  assert.deepEqual([bruten.visas, bruten.hamtad], [12, 3]);
});

test('en film som inte går att mäta prövas en gång, inte en gång för varje ruta', async () => {
  const video = new Pahittad({ takt: 25, rutor: 96 });
  const huvud = oppna(video, { rutor: 96, takt: 24 }, 60);
  assert.equal(await huvud.stall(48), false);
  const sokningar = video.sokt.length;
  assert.equal(await huvud.stall(50), false);
  assert.deepEqual([video.sokt.length, video.hamtad], [sokningar, 1]);
});

test('går filmen inte att hämta får alla rutor som väntar sitt nej på en gång, och nästa fråga försöker igen', async (t) => {
  const video = new Pahittad({ takt: 24, rutor: 96, bryts: Infinity });
  const sidan = globalThis as { document?: unknown };
  sidan.document = { createElement: () => video };
  t.after(() => delete sidan.document);
  const lasare = skapaFilmlasare({ adress: '/film', rutor: 96, takt: 24, bild: { bredd: 16, hojd: 9 } });
  const { signal } = new AbortController();
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map((ruta) => lasare.las(ruta, signal))), [null, null, null, null]);
  assert.equal(video.hamtad, 2);
  assert.equal(await lasare.las(5, signal), null);
  assert.equal(video.hamtad, 4);
});

const BILDER = [47, 49, 95].map((ruta) => ({ ruta, filId: `fil-${ruta}` }));

test('paret kommer ur stillbilderna bara när varje ruta har en, och källorna blandas aldrig', async () => {
  assert.deepEqual(stillbilderna({ fore: 47, efter: 49 }, BILDER), { fore: 'fil-47', efter: 'fil-49' });
  assert.deepEqual(stillbilderna({ fore: 95, efter: null }, BILDER), { fore: 'fil-95', efter: null });
  assert.equal(stillbilderna({ fore: 48, efter: 49 }, BILDER), null);

  const ljus = (varde: number, adress: string): Rutbild => ({ adress, rgb: new Uint8Array(12).fill(varde) });
  const fragat: string[] = [];
  const kallor = (saknas: string | null) => ({
    still: async (fil: string) => (fragat.push(fil), fil === saknas ? null : ljus(fil === 'fil-47' ? 10 : 14, fil)),
    film: async (ruta: number) => (fragat.push(`film-${ruta}`), `film-${ruta}` === saknas ? null : ljus(ruta, `film-${ruta}`)),
  });
  const { signal } = new AbortController();
  const las = async (fore: number | null, efter: number | null, saknas: string | null = null) => ({ ...(await lasParet({ fore, efter }, BILDER, kallor(saknas), signal)), fragat: fragat.splice(0) });
  assert.deepEqual(await las(47, 49), { fore: 'fil-47', efter: 'fil-49', hopp: 4, fragat: ['fil-47', 'fil-49'] });
  // Ruta 49 har en stillbild, men 48 har ingen: då kommer båda ur filmen.
  assert.deepEqual(await las(48, 49), { fore: 'film-48', efter: 'film-49', hopp: 1, fragat: ['film-48', 'film-49'] });
  // En bild som inte gick att läsa ger inget tal, och vid filmens kant finns inget.
  assert.deepEqual(await las(50, 52, 'film-52'), { fore: 'film-50', efter: null, hopp: null, fragat: ['film-50', 'film-52'] });
  assert.deepEqual(await las(47, 49, 'fil-49'), { fore: 'fil-47', efter: null, hopp: null, fragat: ['fil-47', 'fil-49'] });
  assert.deepEqual(await las(95, null), { fore: 'fil-95', efter: null, hopp: null, fragat: ['fil-95'] });
});
