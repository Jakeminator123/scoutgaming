// Fyller lobbyn på den egna datorn: node prov/klick/start.ts --med-spel. Klickprovet av lobbyn använder samma kod.
// Allt efter fixturen går genom samma dörrar som sidorna, aldrig med egen SQL.
import { bolagBakom } from '@scout/grund-bolag';
import type { Databaspool, Tx } from '@scout/grund-databas';
import { type Aktor, type App, loggaIn, oppen, type Rutt, skapaApp, skyddad, svar, type Yta } from '@scout/grund-konton';
import {
  type Granser, publiceraVersion, type Regelprov, sattLage, type Scenprov, skapaSpel, type Tider, tilldelaScen,
} from '@scout/grund-publicering';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { medPool, PROVBOLAG } from './konton.ts';
import type { Provkonto, Startat } from './typer.ts';

/** Det som startaAllt() svarar, utom stängningen. */
export type Igang = Pick<Startat, 'adress' | 'konton' | 'databas'>;

type Provspel = { namn: string; adress: string; sprak: 'sv' | 'en'; minMinor: number; maxMinor: number };

/** Provbolagets två spelbord. Med två måste besökaren välja. Beloppen är hela ören. */
export const PROVSPEL: readonly [Provspel, Provspel] = [
  { namn: 'Kvällsbordet', adress: 'kvallsbordet', sprak: 'sv', minMinor: 2_000, maxMinor: 70_000 },
  { namn: 'Nattbordet', adress: 'nattbordet', sprak: 'en', minMinor: 5_000, maxMinor: 300_000 },
];

/** Bolagen som fixturen lägger in med ett öppet spel var. */
export const FIXTURBOLAG = [{ namn: 'Bolag A', spel: 'Spel A1' }, { namn: 'Bolag B', spel: 'Spel B1' }] as const;

/**
 * Lägger in fixturen som migrator. Sedan ger Scouts utvecklare Provbolaget en scen, och bolagets administratör skapar,
 * publicerar och öppnar PROVSPEL. Körs en gång per databas.
 */
export async function laggUtSpelen({ adress, databas, konton: [scout, bolagets] }: Igang): Promise<void> {
  if (!scout || !bolagets) throw new Error('Startprogrammet gav inte två konton.');
  await medPool(databas.migrator, databas.ca, laggInFixtur);
  await medPool(databas.webb, databas.ca, async (pool) => {
    const app = provapp(adress, pool);
    const utvecklaren = { app, krav: UTVECKLAREN, cookie: kakorna(await loggaInMed(app, scout, 'scout')) };
    const administratoren = { app, krav: ADMINISTRATOREN, cookie: kakorna(await loggaInMed(app, bolagets, 'operator')) };

    const operatorId = await utfor(administratoren, async (tx, aktor) => (await bolagBakom(tx, aktor, PROVBOLAG.slug, 'spel.skapa')).bolag.id);
    await utfor(utvecklaren, (tx, aktor, requestId) =>
      tilldelaScen(tx, aktor, { operatorIds: [operatorId], sceneId: SCENPROV.sceneId, requestId }));

    for (const val of PROVSPEL) {
      const { spel: utkast } = await utfor(administratoren, (tx, aktor, requestId) =>
        skapaSpel(tx, aktor, { operatorId, spel: 'blackjack', namn: val.namn, adress: val.adress, requestId }));
      const ettSpel = { operatorId, gameId: utkast.id };
      const { spel: publicerat } = await utfor(administratoren, (tx, aktor, requestId) => publiceraVersion(tx, aktor, {
        ...ettSpel, expectedRevision: utkast.revision, regelprov: regelprov(val), scenprov: SCENPROV,
        backgroundId: null, tableDesignId: null, requestId,
      }));
      await utfor(administratoren, (tx, aktor, requestId) =>
        sattLage(tx, aktor, { ...ettSpel, lage: 'live', expectedRevision: publicerat.revision, requestId }));
    }
  });
}

// Bevisen --------------------------------------------------------------------------------------------------------
//
// Samma form som i grund/publicering/prov/hjalp.ts. Ytans prövning av regler och scener finns inte än.

const TIDER: Tider = { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 };

function regelprov({ sprak, minMinor, maxMinor }: Provspel): Regelprov {
  const granser: Granser = { forval: 'casual', minMinor, maxMinor, sidoMaxMinor: 5_000, pafyllningMinor: 50_000, markerMinor: [5_000, 10_000] };
  return { spel: 'blackjack', sprak, granser, tider: TIDER } as Regelprov;
}

/** Fixturens första scen, med en docka och scenens eget bord. */
const SCENPROV: Scenprov = {
  sceneId: ID.scener.scen1, sceneVersion: 1, godkand: true, rattighet: 'cleared', dealer: 'docka', bordsform: 'halvcirkel', valtBordsform: null,
};

// Inre -----------------------------------------------------------------------------------------------------------

const LANKVAG = '/logga-in/valj-losenord';

/** Webbens dörrar, inne i processen. */
export const provapp = (ursprung: string, pool: Databaspool): App => skapaApp({
  ursprung, pool: async () => pool, mejl: null, lankvag: LANKVAG, sidor: [{ vag: LANKVAG, sok: ['t'] }], klientadress: () => null,
});

export const UTVECKLAREN = { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'scen.tilldela' } as const;
export const ADMINISTRATOREN = { slag: 'skriv', yta: 'operator' } as const;
type Inne = { app: App; krav: typeof UTVECKLAREN | typeof ADMINISTRATOREN; cookie: string };

/** Arbetet i en egen skrivande rutt, som när någon trycker på en knapp. Ger det som arbetet gav. */
export async function utfor<T>({ app, krav, cookie }: Inne, arbete: (tx: Tx, aktor: Aktor, requestId: string) => Promise<T>): Promise<T> {
  let klart: { gav: T } | undefined;
  await anropa(app, skyddad(app, krav, async ({ tx, aktor, begaran }) => {
    klart = { gav: await arbete(tx, aktor, begaran) };
    return svar(200, { ok: true });
  }), cookie);
  return klart!.gav;
}

export const loggaInMed = (app: App, { namn, losenord }: Pick<Provkonto, 'namn' | 'losenord'>, yta: Yta): Promise<Response> =>
  anropa(app, oppen(app, { slag: 'skriv' }, ({ begaran }) => loggaIn(app, { namn, losenord, ytor: [yta], begaran })));

export const kakorna = (inne: Response): string => inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');

/** Kör rutten i processen, från webbens eget ursprung. Allt utom 200 stoppar utläggningen. */
async function anropa({ ursprung }: App, rutt: Rutt, cookie = ''): Promise<Response> {
  const begaran = new Request(`${ursprung}/prov`, { method: 'POST', headers: { origin: ursprung, ...(cookie && { cookie }) } });
  const svaret = await rutt(begaran, { params: Promise.resolve({}) });
  if (svaret.status !== 200) throw new Error(`Ett steg när spelen lades ut gav ${svaret.status}: ${await svaret.text()}`);
  return svaret;
}
