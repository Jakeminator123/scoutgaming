// Demospelet: ett spelbord hos Scout, ett hos Provbolaget och en provspelare. Allt går genom samma dörrar som sidorna, som
// rollen webb och aldrig med egen SQL. Varje steg är en egen rutt inne i processen, och går att köra om utan att något läggs
// dubbelt: det som finns lämnas orört.
import { bjudIn, type Bolag, hittaBolag, lasTeam, type Medlem, skapaBolag, valjLosenord } from '@scout/grund-bolag';
import { type Databaspool, innehallshash, type Tx } from '@scout/grund-databas';
import {
  type Aktor, type App, type Brev, egetBevis, hittaKonto, type Konto, oppen, registreraSpelare, type Rutt, skyddad, type Svar, svar,
  type Yta,
} from '@scout/grund-konton';
import { kontobrist, LOSENORD, losenordDuger, normaliseraEpost } from '@scout/grund-konton/regler';
import { skapaSpelare } from '@scout/grund-planbok/konto';
import { spelarkonto } from '@scout/grund-planbok/rapport';
import { lasTilldelade, publiceraVersion, PubliceringsFel, skapaSpel, type Spellage, tilldelaScen } from '@scout/grund-publicering';
import { lasBordForSpel } from '@scout/grund-spelbord/uppslag';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { lasScenunderlag } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { provaRegler } from '@scout/spel-blackjack/spelbord';
import { PROVBOLAG } from '../startprogram/konton.ts';
import { loggaInMed, provapp } from '../startprogram/spelen.ts';

/** dolt: svaret syns inte när det skrivs. */
export type Fraga = (text: string, val?: { dolt?: boolean }) => Promise<string>;
/** Utan losenord frågar utläggningen efter det. */
export type Demokonto = { namn: string; losenord?: string };
/** orort: bolaget har döpt om eller tagit bort spelet, och då är id:na null. */
export type Demospel = { bolag: string; namn: string; lage: 'nytt' | 'fanns' | 'orort'; gameId: string | null; bordId: string | null };
export type Demo = { spel: readonly Demospel[]; spelare: string };

/** Ett stopp med en mening som går att visa. Bär aldrig ett lösenord, en adress eller databasens text. */
export class Demostopp extends Error {}

export const DEMOSPELARE = 'provspelare';
export const AVBRUTET = 'Avbrutet. Kommandot går att köra igen.';

type Val = {
  /** Rollen webb. Den som ropar har prövat målet och databasfilerna. */
  pool: Databaspool;
  scout: Demokonto;
  bolagets: Demokonto;
  fraga: Fraga;
  rad(text: string): void;
  /** Steget som pågår görs klart. Nästa börjar aldrig. */
  avbryt?: AbortSignal | undefined;
  /** Det som spelen visar och spelar med. Utan: DEMOT. */
  innehall?: Innehall;
  /** Provspelarens namn. Utan: DEMOSPELARE. */
  spelare?: string;
};
/** forval är nivån. */
type Innehall = { scen: { sceneId: string; version: number; namn: string }; forval: string };
type Bord = { namn: string; adress: string };

const SCOUTS_BORD: Bord = { namn: 'Demobordet', adress: 'demobordet' };
const BOLAGETS_BORD: Bord = { namn: 'Provbordet', adress: 'provbordet' };
/** prive är nivån Mellan. */
const DEMOT: Innehall = { scen: STARTSCEN, forval: 'prive' };
const regelprovet = (forval: string) => provaRegler({ sprak: 'sv', forval });

/** Rutterna nås bara inne i processen. */
const URSPRUNG = 'http://localhost';
const FLEST_FORSOK = 3;

export async function laggUtDemot({ pool, scout, bolagets, fraga, rad, avbryt, innehall = DEMOT, spelare = DEMOSPELARE }: Val): Promise<Demo> {
  const app = provapp(URSPRUNG, pool);
  const hos: Hos = { app, fraga, rad, avbryt, innehall };

  // Scenen prövas innan något skrivs.
  const scouts = await slappIn(hos, 'Scouts konto', scout, 'scout');
  await kravStartscen(hos, scouts);

  const huset = kravOppet(await sokBolag(hos, scouts, { hus: true }), 'Scouts eget bolag');
  const provbolaget = await ordnaBolaget(hos, scouts);
  const inne = await ordnaBolagskontot(hos, scouts, provbolaget, bolagets);
  await ordnaScenen(hos, scouts, [huset, provbolaget]);

  const utlagda = [
    await laggUt(hos, huset, SCOUTS_BORD, (arbete) => skriv<Utlagt | null>(hos, 'Demobordet', scouts, (klar) =>
      skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'spel.publicera' }, async ({ tx, aktor }) =>
        klar(await arbete(tx, aktor))))),
    await laggUt(hos, provbolaget, BOLAGETS_BORD, (arbete) => skriv<Utlagt | null>(hos, 'Provbordet', inne, (klar) =>
      skyddad(app, { slag: 'skriv', yta: 'operator' }, async ({ tx, aktor }) => klar(await arbete(tx, aktor))))),
  ];
  const spel = await medBord(hos, scouts, utlagda);
  await ordnaSpelaren(hos, scouts, huset, spelare);
  return { spel, spelare };
}

// Bolaget och dess konto -------------------------------------------------------------------------------------------

type Hos = { app: App; innehall: Innehall } & Pick<Val, 'fraga' | 'rad' | 'avbryt'>;

const sokBolag = (hos: Hos, scouts: string, sok: { hus: true } | { slug: string }): Promise<Bolag | null> =>
  las<Bolag | null>(hos, 'Sökningen efter bolaget', scouts, (klar) =>
    skyddad(hos.app, { slag: 'las', yta: 'scout', vy: 'chef', ratt: 'bolag.lasa' }, async ({ tx }) => klar(await hittaBolag(tx, sok))));

function kravOppet(bolag: Bolag | null, vad: string): Bolag {
  if (!bolag) throw new Demostopp(`${vad} finns inte i databasen.`);
  if (bolag.lage !== 'active') throw new Demostopp(`${vad} är ${bolag.lage === 'removed' ? 'borttaget' : 'avstängt'}. Inget läggs ut där.`);
  return bolag;
}

async function ordnaBolaget(hos: Hos, scouts: string): Promise<Bolag> {
  const fanns = await sokBolag(hos, scouts, { slug: PROVBOLAG.slug });
  if (fanns) return kravOppet(fanns, PROVBOLAG.namn);
  const nytt = await skriv<Bolag>(hos, PROVBOLAG.namn, scouts, (klar) =>
    skyddad(hos.app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.skapa' }, async ({ tx, aktor, begaran }) =>
      klar(await skapaBolag(tx, aktor, { ...PROVBOLAG, requestId: begaran }))));
  hos.rad(`${PROVBOLAG.namn} är tillagt.`);
  return nytt;
}

/** Bolagets konto, administratör bara i Provbolaget. Ger kakorna. Ett avbrott före lösenordet går att köra om. */
async function ordnaBolagskontot(hos: Hos, scouts: string, bolag: Bolag, bolagets: Demokonto): Promise<string> {
  const vem = 'bolagets konto';
  const epost = normaliseraEpost(bolagets.namn);
  if (epost === null) throw new Demostopp('Bolagets konto ska vara en e-postadress.');
  const { konto, medlem } = await las<{ konto: Konto | null; medlem: Medlem | undefined }>(hos, 'Sökningen efter bolagets konto', scouts, (klar) =>
    skyddad(hos.app, { slag: 'las', yta: 'scout', vy: 'chef', ratt: 'team.lasa' }, async ({ tx, aktor }) => {
      const hittat = await hittaKonto(tx, { namn: epost });
      const team = hittat ? await lasTeam(tx, aktor, bolag.id) : [];
      return klar({ konto: hittat, medlem: team.find(({ kontoId }) => kontoId === hittat?.id) });
    }));
  if (konto && konto.roll !== 'operator') throw new Demostopp('Bolagets konto är redan ett annat slags konto. Välj en annan e-postadress.');
  if (konto && konto.status !== 'active') throw new Demostopp('Bolagets konto är stängt.');
  if (medlem?.lage === 'suspended') throw new Demostopp(`Bolagets konto är avstängt i ${bolag.namn}.`);
  if (medlem && medlem.roll !== 'admin') throw new Demostopp(`Bolagets konto är inte administratör i ${bolag.namn}.`);

  const bjud = (): Promise<Brev | null> => skriv<Brev | null>(hos, 'Inbjudan till bolagets konto', scouts, (klar) =>
    skyddad(hos.app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'team.administrator', tak: 'inbjudan' }, async ({ tx, aktor, begaran }) =>
      klar(await bjudIn(tx, aktor, { operatorId: bolag.id, epost, roll: 'admin', requestId: begaran }))));

  if (konto?.klart) {
    // Lösenordet först: ett konto som någon annan har får aldrig en plats i bolaget härifrån.
    const inne = await slappIn(hos, vem, bolagets, 'operator');
    if (medlem?.lage !== 'active') {
      await bjud();
      hos.rad(`Bolagets konto är med i ${bolag.namn}.`);
    }
    return inne;
  }
  const losenord = bolagets.losenord ?? (await nyttLosenord(hos, vem, 'personal'));
  if (!losenordDuger(losenord, 'personal')) throw new Demostopp(kravText(vem, 'personal'));
  const brev = await bjud();
  if (!brev) throw new Demostopp('Någon valde lösenord till bolagets konto i samma stund. Kör kommandot igen.');
  // Länken går aldrig ut härifrån.
  await skriv<null>(hos, 'Valet av lösenord till bolagets konto', '', () =>
    oppen(hos.app, { slag: 'skriv' }, ({ begaran }) => valjLosenord(hos.app, { nyckel: brev.lank, losenord, begaran })));
  hos.rad(`Bolagets konto är skapat, som administratör i ${bolag.namn}.`);
  return slappIn(hos, vem, { namn: epost, losenord }, 'operator');
}

// Scenen -----------------------------------------------------------------------------------------------------------

/** Beviset att startscenen får läggas ut. En stillbild har inga rörelser, så handlingarna läses inte. */
const scenprovet = async (tx: Tx, { scen, forval }: Innehall) =>
  provaScen(await lasScenunderlag(tx, scen.sceneId, scen.version, null), { handlingar: [], tider: regelprovet(forval).tider });

async function kravStartscen(hos: Hos, scouts: string): Promise<void> {
  const FORST = 'Lägg in startinnehållet först. Inget är ändrat.';
  const { brister } = await las<Awaited<ReturnType<typeof scenprovet>>>(hos, 'Prövningen av startscenen', scouts, (klar) =>
    skyddad(hos.app, { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'scen.lasa' }, async ({ tx }) => klar(await scenprovet(tx, hos.innehall))), {
    saknas: `Startscenen finns inte i databasen. ${FORST}`,
  });
  if (brister.length > 0) throw new Demostopp(`Startscenen går inte att lägga ut: ${brister.join(' ')} ${FORST}`);
}

/** En återkallad scen är någons val och tilldelas inte igen. */
async function ordnaScenen(hos: Hos, scouts: string, bolagen: readonly Bolag[]): Promise<void> {
  const { app, rad, innehall: { scen } } = hos;
  const raderna = await las<{ bolag: Bolag; aterkallad: boolean | null }[]>(hos, 'Läsningen av bolagens scener', scouts, (klar) =>
    skyddad(app, { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'scen.lasa' }, async ({ tx, aktor }) => {
      const rader = [];
      for (const bolag of bolagen) {
        const har = (await lasTilldelade(tx, aktor, bolag.id)).find(({ sceneId }) => sceneId === scen.sceneId);
        rader.push({ bolag, aterkallad: har ? har.aterkallad !== null : null });
      }
      return klar(rader);
    }));
  for (const { bolag, aterkallad } of raderna) if (aterkallad) rad(`${scen.namn} är återkallad hos ${bolag.namn}. Det lämnas så.`);
  const saknar = raderna.filter(({ aterkallad }) => aterkallad === null).map(({ bolag }) => bolag);
  if (saknar.length === 0) return;
  await skriv<null>(hos, 'Tilldelningen av startscenen', scouts, (klar) =>
    skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'scen.tilldela' }, async ({ tx, aktor, begaran }) => {
      await tilldelaScen(tx, aktor, { operatorIds: saknar.map(({ id }) => id), sceneId: scen.sceneId, requestId: begaran });
      return klar(null);
    }));
  rad(`${scen.namn} är tilldelad ${saknar.map(({ namn }) => namn).join(' och ')}.`);
}

// Spelen -----------------------------------------------------------------------------------------------------------

/** Samma innehåll ger alltid samma nyckel, så att en körning till hittar det som redan finns. */
const fastNyckel = (innehall: object): string =>
  innehallshash(innehall).slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** Så svarar skapaSpel när nyckelns spel har fått ett annat namn eller är borttaget. Inget är då skrivet. */
const BOLAGET_HAR_ANDRAT: ReadonlySet<string> = new Set(['nyckel_anvand', 'borttaget']);

/** senare: spelet har redan bytt till en senare version. Bolaget har lagt ut den, eller demot med andra tal. */
type Utlagt = { gameId: string; fanns: boolean; nyVersion: boolean; senare: boolean; lage: Spellage };

/** Spelet och dess version i samma transaktion. null: bolaget har döpt om eller tagit bort spelet. */
async function skapaOchPublicera(tx: Tx, aktor: Aktor, bolag: Bolag, { namn, adress }: Bord, innehall: Innehall): Promise<Utlagt | null> {
  const operatorId = bolag.id;
  let skapat: Awaited<ReturnType<typeof skapaSpel>>;
  try {
    const requestId = fastNyckel({ demo: 'spel', bolag: bolag.slug, adress });
    skapat = await skapaSpel(tx, aktor, { operatorId, spel: 'blackjack', namn, adress, requestId });
  } catch (fel) {
    if (fel instanceof PubliceringsFel && BOLAGET_HAR_ANDRAT.has(fel.kod)) return null;
    throw fel;
  }
  const { id: gameId, revision: expectedRevision } = skapat.spel;
  const scenprov = await scenprovet(tx, innehall);
  const regelprov = regelprovet(innehall.forval);
  const { sceneId, version } = innehall.scen;
  // oppna öppnar bara ett utkast. Ett pausat spel förblir pausat.
  const { spel, version: demots, upprepad } = await publiceraVersion(tx, aktor, {
    operatorId, gameId, expectedRevision, regelprov, scenprov, backgroundId: null, tableDesignId: null, oppna: true,
    requestId: fastNyckel({ demo: 'version', bolag: bolag.slug, scen: { sceneId, version }, regler: regelprov }),
  });
  return { gameId, fanns: skapat.upprepad, nyVersion: !upprepad, senare: spel.version !== demots, lage: spel.lage };
}

type Utfor = (arbete: (tx: Tx, aktor: Aktor) => Promise<Utlagt | null>) => Promise<Utlagt | null>;

async function laggUt({ rad, innehall }: Hos, bolag: Bolag, bord: Bord, utfor: Utfor): Promise<Omit<Demospel, 'bordId'>> {
  const utlagt = await utfor((tx, aktor) => skapaOchPublicera(tx, aktor, bolag, bord, innehall));
  const vilket = `${bord.namn} hos ${bolag.namn}`;
  const svaret = { bolag: bolag.namn, namn: bord.namn };
  if (!utlagt) {
    rad(`${vilket} har fått ett annat namn eller är borttaget. Det lämnas så.`);
    return { ...svaret, lage: 'orort', gameId: null };
  }
  const { gameId, fanns, nyVersion, senare, lage } = utlagt;
  rad(`${vilket} ${!fanns ? 'är utlagt' : nyVersion ? 'har fått en ny version' : 'fanns redan'}.`);
  if (senare) rad(`${vilket} visar en senare version än demots. Det lämnas så.`);
  if (lage !== 'live') rad(`${vilket} är pausat. Det lämnas så, och syns inte i lobbyn.`);
  return { ...svaret, lage: fanns ? 'fanns' : 'nytt', gameId };
}

/** Databasen ger spelet dess bord när det får sin första version. */
async function medBord(hos: Hos, scouts: string, spelen: readonly Omit<Demospel, 'bordId'>[]): Promise<Demospel[]> {
  const alla = await las<Demospel[]>(hos, 'Sökningen efter borden', scouts, (klar) =>
    skyddad(hos.app, { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'spel.lasa' }, async ({ tx }) => {
      const med: Demospel[] = [];
      for (const spel of spelen) med.push({ ...spel, bordId: (spel.gameId && (await lasBordForSpel(tx, spel.gameId))?.bordId) ?? null });
      return klar(med);
    }));
  const utan = alla.find(({ gameId, bordId }) => gameId !== null && bordId === null);
  if (utan) throw new Demostopp(`${utan.namn} hos ${utan.bolag} har inget bord att öppna. Spelet lades ut innan databasfil 040 kördes.`);
  return alla;
}

// Provspelaren -----------------------------------------------------------------------------------------------------

/** Hos Scout, så att kontot går hos alla bolag. Startkrediten ger databasen, en enda gång, när spelaren skapas. */
async function ordnaSpelaren(hos: Hos, scouts: string, huset: Bolag, namn: string): Promise<void> {
  const { app, rad } = hos;
  const konto = await las<Konto | null>(hos, 'Sökningen efter provspelaren', scouts, (klar) =>
    skyddad(app, { slag: 'las', yta: 'scout', vy: 'chef', ratt: 'spelare.lasa' }, async ({ tx }) => klar(await hittaKonto(tx, { namn }))));
  if (konto) {
    if (konto.roll !== 'player') throw new Demostopp(`Namnet ${namn} hör redan till ett annat slags konto.`);
    if (konto.status !== 'active') throw new Demostopp(`Kontot ${namn} är spärrat.`);
    const inne = await slappIn(hos, namn, { namn }, 'player');
    // Namnet kan vara taget av en spelare hos ett annat bolag. Den når inte Scouts bord, och ett konto flyttas aldrig.
    const eget = await las<{ bolagId: string } | null>(hos, 'Läsningen av provspelarens konto', inne, (klar) =>
      skyddad(app, { slag: 'las', yta: 'player' }, async ({ tx, aktor }) => klar(await spelarkonto(tx, egetBevis(tx, aktor)))));
    if (eget?.bolagId !== huset.id) {
      throw new Demostopp(`${namn} är redan spelare hos ett annat bolag än ${huset.namn} och kan inte spela hos alla. Kontot lämnas orört.`);
    }
    return rad(`${namn} fanns redan, och lösenordet stämmer.`);
  }
  const losenord = await nyttLosenord(hos, namn, 'player');
  if (kontobrist(namn, losenord)) throw new Demostopp(kravText(namn, 'player'));
  await skriv<null>(hos, `Registreringen av ${namn}`, '', () =>
    oppen(app, { slag: 'skriv' }, ({ begaran }) =>
      registreraSpelare(app, { namn, losenord, sprak: 'sv', bolagId: huset.id, begaran }, skapaSpelare)));
  rad(`${namn} är skapad.`);
}

// Lösenorden -------------------------------------------------------------------------------------------------------

type Slag = keyof typeof LOSENORD;

const kravText = (vem: string, slag: Slag): string =>
  `Lösenordet till ${vem} ska ha ${LOSENORD[slag].min} till ${LOSENORD[slag].max} tecken.`;

/** Skrivs två gånger och prövas innan kontot skrivs. */
async function nyttLosenord({ fraga, rad }: Hos, vem: string, slag: Slag): Promise<string> {
  for (let nr = 1; nr <= FLEST_FORSOK; nr += 1) {
    const losenord = await fraga(`Välj ett lösenord till ${vem}, minst ${LOSENORD[slag].min} tecken:`, { dolt: true });
    if (!losenordDuger(losenord, slag)) rad(kravText(vem, slag));
    else if ((await fraga('Skriv samma lösenord en gång till:', { dolt: true })) === losenord) return losenord;
    else rad('De två lösenorden är inte lika.');
  }
  throw new Demostopp(`Inget lösenord till ${vem} blev valt. Kör kommandot igen.`);
}

/** Loggar in och ger kakorna. */
async function slappIn(hos: Hos, vem: string, konto: Demokonto, yta: Yta): Promise<string> {
  const losenord = konto.losenord ?? (await hos.fraga(`Lösenordet till ${vem}:`, { dolt: true }));
  kravFortsatt(hos);
  const inne = await loggaInMed(hos.app, { namn: konto.namn, losenord }, yta).catch((fel: unknown) => {
    // loggaInMed har svarets kod i felets text. Bara koden får gå vidare.
    const kod = /"kod":"([a-z_]+)"/.exec(String(fel))?.[1] ?? 'okant';
    const felUppgifter = `Fel namn eller lösenord till ${vem}.`;
    throw nej(`Inloggningen med ${vem}`, kod, { ej_inloggad: felUppgifter, ogiltigt: felUppgifter });
  });
  return inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
}

// Stegen -----------------------------------------------------------------------------------------------------------

function kravFortsatt({ avbryt }: Hos): void {
  if (avbryt?.aborted) throw new Demostopp(AVBRUTET);
}

type Meningar = Readonly<Record<string, string>>;
const MENINGAR: Meningar = {
  for_manga: 'För många försök. Vänta en stund och kör kommandot igen.',
  adress_upptagen: 'Adressen är upptagen av något annat.',
  scen_ej_tilldelad: `Bolaget får inte använda ${STARTSCEN.namn}. Tilldela scenen igen och kör kommandot igen.`,
};

/** En egen mening för koden, annars bara koden. */
const nej = (vad: string, kod: string, egna: Meningar = {}): Demostopp =>
  new Demostopp(egna[kod] ?? `${vad} gick inte. ${MENINGAR[kod] ?? `Felkoden är ${kod}.`}`);

/** Kör en rutt i processen och ger det som den lämnade till klar. Allt utom 200 stoppar kommandot. */
const steg = (method: 'GET' | 'POST') =>
  async <T>(hos: Hos, vad: string, kakor: string, bygg: (klar: (gav: T) => Svar) => Rutt, egna?: Meningar): Promise<T> => {
    kravFortsatt(hos);
    let gav: T | undefined;
    const rutt = bygg((varde) => {
      gav = varde;
      return svar(200, { ok: true });
    });
    const begaran = new Request(`${URSPRUNG}/demo`, { method, headers: { origin: URSPRUNG, ...(kakor && { cookie: kakor }) } });
    const svaret = await rutt(begaran, { params: Promise.resolve({}) });
    if (svaret.status !== 200) throw nej(vad, ((await svaret.json()) as { kod: string }).kod, egna);
    return gav as T;
  };
const las = steg('GET');
const skriv = steg('POST');
