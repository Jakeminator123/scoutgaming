// Hjälpen till klickprovet av Filmbordet i spelaren.test.ts, i telefonens bredd: en hel riktig hand med en filmdealer, där det första
// kortet har en film och det andra har en som är borta, en omladdning mitt i given, och bolagets byte till dockan mitt i rundan, som
// syns först när nästa insatsfönster öppnar. Chrome gör filmen med sin egen kodare, så här behövs ingen FFmpeg och ingen fil i Git.
// Filen har inga egna prov. Kräver laggUtDealerbordet.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import type { Fyrhorning } from '@scout/innehall-bord/format';
import { kortHorn, skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { skapaDealer } from '@scout/innehall-dockor/lagring';
import type { Filmklipp, Kortspar } from '@scout/innehall-filmklipp/format';
import { godkannFilmdealerversion, sparaFilmdealerversion } from '@scout/innehall-filmklipp/lagring';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { ID } from '@scout/prov-fixtur';
import type { Page } from 'playwright-core';
import { DEALERSCENEN } from '../../startprogram/dealerbordet.ts';
import { laggTillPublika, PUBLIKT } from '../../startprogram/filerna.ts';
import { FILMBORDET, laggUtFilmbordet } from '../../startprogram/filmbordet.ts';
import { medPool, PROVBOLAG } from '../../startprogram/konton.ts';
import { kakorna, loggaInMed, provapp } from '../../startprogram/spelen.ts';
import type { Startat } from '../../startprogram/typer.ts';
import { type OppenSida, utanSidbytet } from '../../webblasare.ts';
import { enRad } from './allt.ts';
import { laggSko } from './bordet.ts';
import { korten, nySpelare } from './dealern.ts';
import { sparaBilden } from './gra-studio.ts';
import { bokfort, knappen, peka, raden, rutan } from './handen.ts';
import { brister } from './lobbyn.ts';
import { STARTKREDIT } from './registreringen.ts';
import { bordetFor } from './spelet.ts';

// Filmen ----------------------------------------------------------------------------------------------------------

const DEALERN = 'Provdealer vid bordet';
/** Ruta 3 på bordet är plats 4. */
const [RUTA, PLATS] = [3, 4] as const;
const [RUTOR, TAKT] = [63, 30];
/** Kortet ligger på bordet från den här rutan. Handen kommer in tidigare, och är kvar till filmens slut. */
const [LANDAR, HANDEN] = [40, 20];
/** Liten, så att kodaren hinner med på en dator utan grafikkort. Ytan i scenen är ändå hela kamerans bild. */
const BILD = { bredd: 320, hojd: 180 };
/** Färgerna finns ingen annanstans på bordet. Kroppen syns i varje ruta, och handen bara när filmen har gått en bit. */
const FARGER = { kropp: [210, 40, 170], hand: [40, 60, 230] } as const;

/**
 * En MP4 med bilden överst och masken under, inspelad i sidan. Den är lite längre än klippet, så att den sista rutan alltid finns.
 * Inspelningen går på riktig klocka, och en kodare som inte hinner med tappar rutor, oftast filmens slut. En sådan film görs om.
 */
async function filma(sida: Page): Promise<Buffer> {
  const svar = await sida.evaluate(async ({ bild: { bredd, hojd }, rutor, takt, handen, farger }) => {
    type Pensel = {
      fillStyle: string; fillRect(x: number, y: number, bredd: number, hojd: number): void;
      drawImage(bild: object, x: number, y: number): void; getImageData(x: number, y: number, bredd: number, hojd: number): { data: ArrayLike<number> };
    };
    type Duk = { width: number; height: number; getContext(slag: '2d'): Pensel; captureStream(takt: number): unknown };
    type Inspelare = { start(): void; stop(): void; addEventListener(namn: string, gor: (vad: { data: Blob }) => void): void };
    type Video = { src: string; currentTime: number; addEventListener(namn: string, gor: () => void): void };
    const { document, MediaRecorder } = globalThis as unknown as {
      document: { createElement(namn: 'canvas'): Duk; createElement(namn: 'video'): Video };
      MediaRecorder: { new (strom: unknown, val: object): Inspelare; isTypeSupported(typ: string): boolean };
    };
    const mimeType = ['avc1.42E01E', 'vp09.00.10.08'].map((kodare) => `video/mp4;codecs=${kodare}`).find((typ) => MediaRecorder.isTypeSupported(typ));
    if (mimeType === undefined) throw new Error('Den här Chrome kan inte göra en film i MP4.');
    const duk = document.createElement('canvas');
    [duk.width, duk.height] = [bredd, 2 * hojd];
    const pensel = duk.getContext('2d');
    /** Samma former i bilden och i masken: färgen överst, och vitt under. */
    const rita = (ruta: number): void => {
      pensel.fillStyle = 'black';
      pensel.fillRect(0, 0, bredd, 2 * hojd);
      const former = [{ farg: farger.kropp, x: 0.35, y: 0, b: 0.3, h: 0.3 }, ...(ruta < handen ? [] : [{ farg: farger.hand, x: 0.66 - 0.16 * Math.min(1, ruta / rutor), y: 0.1, b: 0.15, h: 0.2 }])];
      for (const { farg, x, y, b, h } of former) {
        for (const [fyll, ned] of [[`rgb(${farg.join()})`, 0], ['white', hojd]] as const) {
          pensel.fillStyle = fyll;
          pensel.fillRect(x * bredd, ned + y * hojd, b * bredd, h * hojd);
        }
      }
    };
    const spelaIn = async (rutor: number): Promise<Blob[]> => {
      rita(0);
      const inspelare = new MediaRecorder(duk.captureStream(takt), { mimeType, videoBitsPerSecond: 2_000_000 }), bitar: Blob[] = [];
      inspelare.addEventListener('dataavailable', ({ data }) => bitar.push(data));
      const [igang, klar] = ['start', 'stop'].map((vad) => new Promise<void>((slut) => inspelare.addEventListener(vad, () => slut())));
      // Filmens tid räknas från den första bilden, som kan komma före «start».
      const borjan = performance.now();
      inspelare.start();
      await Promise.all([igang, new Promise<void>((slut) => {
        const klocka = setInterval(() => {
          const ruta = Math.floor(((performance.now() - borjan) * takt) / 1000);
          rita(ruta);
          if (ruta < rutor) return;
          clearInterval(klocka);
          slut();
        }, 1000 / takt);
      })]);
      inspelare.stop();
      await klar;
      return bitar;
    };
    // En kall kodare tappar bilder i upp till ett par sekunder, så den första inspelningen kastas.
    await spelaIn(1);
    /**
     * Söker till klippets sista ruta. Där har handen kommit ända hit, och det har den inte i någon ruta som är mycket tidigare. En
     * film som är för kort stannar på sin egen sista, och en med ett hål visar rutan före hålet.
     */
    const arHel = async (film: Blob): Promise<boolean> => {
      const video = document.createElement('video');
      const nar = (namn: string): Promise<void> => new Promise((klar, nej) => {
        video.addEventListener(namn, klar);
        video.addEventListener('error', () => nej(new Error('Den inspelade filmen går inte att läsa.')));
      });
      const laddad = nar('loadeddata');
      video.src = URL.createObjectURL(film);
      await laddad;
      const framme = nar('seeked');
      video.currentTime = (rutor - 0.5) / takt;
      await framme;
      pensel.drawImage(video, 0, 0);
      const { data } = pensel.getImageData(0.52 * bredd, 0.2 * hojd, 1, 1);
      return farger.hand.every((del, kanal) => Math.abs(del - data[kanal]!) < 30);
    };
    let film: Blob, forsok = 0;
    do {
      if (++forsok > 4) throw new Error('Chrome hann inte spela in hela filmen på fyra försök. Datorn är för hårt lastad.');
      film = new Blob(await spelaIn(rutor + takt / 2));
    } while (!(await arHel(film)));
    const byte = new Uint8Array(await film.arrayBuffer());
    let text = '';
    for (const ett of byte) text += String.fromCharCode(ett);
    return btoa(text);
  }, { bild: BILD, rutor: RUTOR, takt: TAKT, handen: HANDEN, farger: FARGER });
  return Buffer.from(svar, 'base64');
}

/** Kortets hörn i varje ruta: rakt från skon till sin plats, och sedan stilla där. */
function sparet(kort: number): Kortspar {
  const slut = kortHorn(kortplats(`P${PLATS}H1C${kort}`)), { mitt } = skomynning(MATT);
  const mitten = [0, 1, 2].map((axel) => slut.reduce((summa, punkt) => summa + punkt[axel]!, 0) / 4);
  const rutor = Array.from({ length: RUTOR }, (_, ruta) => {
    const kvar = Math.max(0, 1 - ruta / LANDAR);
    return slut.map((punkt) => punkt.map((del, axel) => del + kvar * (mitt[axel]! - mitten[axel]!))) as unknown as Fyrhorning;
  });
  return { form: 1, bilderPerSekund: TAKT, drag: [{ nr: 1, rutor }] };
}

/** En godkänd filmdealer med kort 1 och 2 till platsen. Svaret är adressen till filmen som aldrig lämnas ut, den för kort 2. */
async function laggInDealern({ databas, filer }: Pick<Startat, 'databas' | 'filer'>, filmen: Buffer): Promise<string> {
  const fil = (innehall: Buffer, contentType: string): { fil: Fil; innehall: Buffer } => {
    const [id, sha256] = [randomUUID(), createHash('sha256').update(innehall).digest('hex')];
    const path = filsokvag('filmklipp', id, sha256, contentType);
    return { innehall, fil: { id, slag: 'filmklipp', store: 'public', path, sha256, bytes: innehall.length, contentType, personId: null } };
  };
  const dealerId = randomUUID(), skon = { namn: SKON, version: '1' };
  const klippen = [1, 2].map((kort) => {
    const klipp: Filmklipp = {
      id: randomUUID(), dealer: dealerId, handling: 'ge-kort', plats: PLATS, hand: 1, kort, riktning: null, fran: skon, till: skon,
      tagning: null, rorelse: null, handbyte: null, slappruta: LANDAR, metod: 'genererad-dockfilm', kvalitet: 'prov', gjordUr: null, rutor: RUTOR,
      bilderPerSekund: TAKT, bild: BILD, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild }, genomskinlighet: 'mask', generation: 'prov-1', kamera: 'kamera-1',
      bordsform: MATT.form, rattighet: 'cleared', granskning: 'pending',
    };
    return { klipp, film: fil(filmen, 'video/mp4'), spar: fil(Buffer.from(JSON.stringify(sparet(kort))), 'application/json') };
  });
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, async (tx) => {
    // Dockans eget schema, som filmerna i --film också är gjorda för.
    const { rows: [schema] } = await tx.query<{ id: string; version: number }>(
      'SELECT schedule_id AS id, schedule_version AS version FROM studio.scene_versions WHERE scene_id = $1 AND version = $2',
      [DEALERSCENEN.sceneId, DEALERSCENEN.version],
    );
    await skapaDealer(tx, { id: dealerId, namn: DEALERN, slag: 'film', person: null, agare: 'scout' });
    for (const { film, spar } of klippen) for (const ett of [film, spar]) await registreraFil(tx, ett.fil);
    await sparaFilmdealerversion(tx, {
      dealerId, version: 1, schema: schema!, klipp: klippen.map(({ klipp, film, spar }) => ({ klipp, film: film.fil.id, spar: spar.fil.id })),
    });
    await godkannFilmdealerversion(tx, { dealerId, version: 1, av: ID.konton.scout });
  }));
  const [forsta, andra] = klippen as [(typeof klippen)[number], (typeof klippen)[number]];
  laggTillPublika(filer, [forsta.film, forsta.spar, andra.spar].map(({ fil: { path }, innehall }) => [path, innehall]));
  return `${PUBLIKT}/${andra.film.fil.path}`;
}

// Det som syns ------------------------------------------------------------------------------------------------------

type Syns = { readonly kropp: boolean; readonly hand: boolean };
/** Väntar tills filmens två färger syns, eller inte syns, i scenens egen bild. Kräver sparaBilden. */
async function filmenVisar(sida: Page, sokt: Syns): Promise<void> {
  await sida.waitForFunction(({ vill, farger }) => {
    type Yta = { width: number; height: number; getContext(slag: '2d'): Pensel };
    type Pensel = { imageSmoothingEnabled: boolean; drawImage(...allt: unknown[]): void; getImageData(...matt: number[]): { data: ArrayLike<number> } };
    const { document } = globalThis as unknown as { document: { querySelector(vad: string): Yta | null; createElement(vad: 'canvas'): Yta } };
    const scenen = document.querySelector('[data-bord] canvas');
    if (!scenen) return false;
    const liten = document.createElement('canvas');
    [liten.width, liten.height] = [96, 54];
    const pensel = liten.getContext('2d');
    pensel.imageSmoothingEnabled = false;
    pensel.drawImage(scenen, 0, 0, 96, 54);
    const { data } = pensel.getImageData(0, 0, 96, 54);
    const syns = (farg: readonly number[]): boolean => {
      let antal = 0;
      // Kodaren flyttar färgen några steg.
      for (let i = 0; i < data.length; i += 4) if (farg.every((del, kanal) => Math.abs(del - data[i + kanal]!) < 30)) antal++;
      return antal >= 8;
    };
    return syns(farger.kropp) === vill.kropp && syns(farger.hand) === vill.hand;
  }, { vill: sokt, farger: FARGER });
}

/** Noterar när Stanna först står i konsolen, på datorns klocka, som servern också har. Börjar om vid en omladdning. */
const noteraTuren = (sida: Page): Promise<unknown> => sida.addInitScript(() => {
  const { document, MutationObserver } = globalThis as unknown as {
    document: { querySelectorAll(vad: string): Iterable<{ textContent: string | null }> };
    MutationObserver: new (gor: () => void) => { observe(vad: object, val: object): void };
  };
  const fonstret = globalThis as unknown as { turen?: number };
  new MutationObserver(() => {
    if (fonstret.turen === undefined && [...document.querySelectorAll('[data-konsol] button')].some((en) => en.textContent === 'Stanna')) fonstret.turen = Date.now();
  }).observe(document, { subtree: true, childList: true, characterData: true });
});
const turen = (sida: Page): Promise<number | undefined> => sida.evaluate(() => (globalThis as unknown as { turen?: number }).turen);
/** Chromes klocka och Nodes är samma dators, men läses var för sig. */
const KLOCKORNA = 15;

async function planen(pool: Databaspool, bordId: string): Promise<{ endAt: number; turnAt: number }> {
  const { rows: [bord] } = await pool.query<{ plan: { endAt: number; turnAt: number } }>("SELECT state->'plan' AS plan FROM play.tables WHERE id = $1", [bordId]);
  return bord!.plan;
}

/** Bolagets administratör byter dealer på Filmbordet till dockan, i samma rutt som Ändra spel. Inloggningen körs i provet. */
async function bytTillDockan({ adress, databas, konton }: Startat, pool: Databaspool): Promise<void> {
  const { rows: [spelet] } = await pool.query<{ revision: number }>(
    "SELECT g.revision FROM publish.games g JOIN publish.game_addresses a ON a.game_id = g.id WHERE a.address = $1 AND a.state = 'current'", [FILMBORDET.adress],
  );
  let cookie = '';
  await medPool(databas.webb, databas.ca, async (webbens) => { cookie = kakorna(await loggaInMed(provapp(adress, webbens), konton[1]!, 'operator')); });
  const svaret = await fetch(`${adress}/api/spelbolag/${PROVBOLAG.slug}/spel/${FILMBORDET.adress}`, {
    method: 'POST', headers: { origin: adress, 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      revision: spelet!.revision, namn: FILMBORDET.namn, sprak: 'sv', grans: 'casual', scen: DEALERSCENEN.sceneId, version: DEALERSCENEN.version,
      bakgrund: null, bord: null,
    }),
  });
  assert.deepEqual([svaret.status, ((await svaret.json()) as { adress: unknown }).adress], [200, FILMBORDET.adress]);
}

// Stegen ------------------------------------------------------------------------------------------------------------

const NAMN = 'filmens.bord';

/** Ett eget konto och ett eget spelbord. Given går på riktig klocka: korten kommer efter 7,2, 9,7, 12,2 och 14,7 sekunder. */
export async function provaFilmbordet({ sida, fel, nytt }: OppenSida, igang: Startat, pool: Databaspool): Promise<void> {
  // Sidan står på startsidan, där rummet byggs på processorn. Inspelningen hade tappat rutor så länge det pågår.
  await sida.goto('about:blank');
  const { adress } = igang, duken = await nytt('about:blank');
  const [borta] = await Promise.all([
    filma(duken.sida).finally(duken.stang).then((filmen) => laggInDealern(igang, filmen)), nySpelare(sida, igang, NAMN),
  ]);
  await laggUtFilmbordet(igang, DEALERN);
  const bord = await bordetFor(pool, PROVBOLAG.slug, FILMBORDET.adress);
  const hamtade: string[] = [];
  sida.on('request', (fraga) => hamtade.push(fraga.url().replace(adress, '')));
  const efterScenen = (): string[] => hamtade.filter((vag) => vag.startsWith('/api/spelare/scen'));
  const scenen = sida.locator('[data-bord][data-scen="dealer"]'), ligger = (kort: string) => sida.locator(`[data-bord][data-scenkort~="${kort}"]`);

  await sida.setViewportSize({ width: 390, height: 844 });
  await sparaBilden(sida);
  await noteraTuren(sida);
  await sida.goto(`${adress}/${PROVBOLAG.slug}/blackjack/${FILMBORDET.adress}`);
  // Hon har ingen vila, så den första bilden är början på det klipp som går att läsa.
  await scenen.waitFor();
  await filmenVisar(sida, { kropp: true, hand: false });
  assert.deepEqual(await brister(sida), []);

  await rutan(sida, RUTA).click();
  await knappen(sida, 'Lägg 50,00 kr').click();
  await knappen(sida, 'Redo').waitFor();
  // Spelaren får 19. Dealern har 7 och 9 och drar 2: 18.
  await laggSko(pool, bord, ['10♠', '7♣', '9♦', '9♥', '2♣']);
  await peka(sida, knappen(sida, 'Redo'));
  await raden(sida).getByText('Korten delas ut').waitFor();
  const { endAt, turnAt } = await planen(pool, bord);

  // Kort 1 har en film: handen syns bara när den spelas.
  await filmenVisar(sida, { kropp: true, hand: true });
  await ligger(`P${PLATS}H1C1`).waitFor();

  // Omladdningen mitt i given. Det som ligger spelas aldrig igen, och kort 2, vars film är borta, läggs ändå.
  await sida.reload();
  assert.ok(Date.now() < endAt, 'omladdningen hann bli efter given');
  await ligger(`P${PLATS}H1C2`).waitFor();
  await filmenVisar(sida, { kropp: true, hand: false });
  assert.ok(hamtade.includes(borta), 'filmen som är borta har hämtats');

  await knappen(sida, 'Stanna').waitFor();
  const fick = await turen(sida);
  assert.ok(fick !== undefined && fick >= turnAt - KLOCKORNA, `knapparna kom ${turnAt - (fick ?? 0)} ms före turen`);
  const alla = ['DC1', 'DC2', `P${PLATS}H1C1`, `P${PLATS}H1C2`];
  assert.deepEqual(await korten(sida), { scenen: alla, sidans: alla });

  // Bolaget byter dealer mitt i rundan. Filmen är kvar rundan ut, och ingen frågar efter den nya scenen.
  await bytTillDockan(igang, pool);
  await peka(sida, knappen(sida, 'Stanna'));
  await raden(sida).getByText(/^Du vann 50,00\skr$/).waitFor();
  await filmenVisar(sida, { kropp: true, hand: false });
  assert.deepEqual([efterScenen(), hamtade.some((vag) => vag.startsWith(`${PUBLIKT}/dockor/`))], [[], false]);
  // Saldot i sidan är databasens, och en insats och en vinst är allt som är bokfört.
  assert.match(await enRad(sida.locator('[data-bord]')), /1 050,00 kr/);
  const { saldo, reserverat, rorelser } = await bokfort(pool, bord, NAMN);
  assert.deepEqual({ saldo, reserverat, rorelser }, { saldo: STARTKREDIT + 5_000, reserverat: 0, rorelser: [['stake', -5_000], ['payout', 10_000]] });

  // Nästa insatsfönster har dockan.
  await knappen(sida, 'Lägg 50,00 kr').waitFor();
  await filmenVisar(sida, { kropp: false, hand: false });
  await scenen.waitFor();
  assert.deepEqual(efterScenen(), [`/api/spelare/scen?${new URLSearchParams({ bord, version: '2' })}`]);
  assert.ok(hamtade.some((vag) => vag.startsWith(`${PUBLIKT}/dockor/`)), 'dockan är hämtad');
  assert.deepEqual(await brister(sida), []);

  const [saknade, andra] = [true, false].map((ja) => utanSidbytet(fel).filter((rad) => rad.includes(borta) === ja));
  assert.ok(saknade!.length > 0, 'det var den andra filmen som saknades');
  assert.deepEqual(andra, [], 'konsolen är tom så när som på filmen som är borta');
}
