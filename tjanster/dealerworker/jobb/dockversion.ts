// Det som ta-emot-docka och latta-varianter har gemensamt: dealerns person, rörelseprovet, och versionen som jobbet slutar med.
import { SakertFel } from '@scout/grund-databas';
import { FilFel } from '@scout/grund-filer';
import { lasDocknummer, type Mottagning, sparaProvbakning, taEmotDockversion } from '@scout/innehall-dockor/lagring';
import { bakaRorelser } from '@scout/innehall-dockor/ta-emot';
import { dealerbevis, kravPerson, taDealerlas } from '@scout/innehall-personer/lagring';
import type { Bakare } from '@scout/innehall-rigg/baka';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { Jobbstopp, type Resultat } from '../typer.ts';
import { medStopp, skriv, sparaFil, type Val } from './filer.ts';
import { provenUr } from './gor-docka.ts';
import { kravRorelserna, PROVETS_RADER, rorelseId, type Sparkalla } from './provets-rorelser.ts';

/** Filtypen på varje docka, och på varje bakad rörelse. */
const [GLB, GZIP] = ['model/gltf-binary', 'application/gzip'];

/** Jobbets person ska vara dealerns, och ha sagt ja. Utan person på jobbet får dealern inte ha någon. */
export async function kravDealer({ hamtat: { personId }, db }: Val, dealerId: string): Promise<void> {
  const bevis = await skriv(db, (tx) => dealerbevis(tx, { dealerId, andamal: 'bygga', nu: new Date() }));
  if ((bevis === null) !== (personId === null)) throw new Jobbstopp('underlag');
}

export const sparaDocka = (val: Val, dealerId: string, innehall: Uint8Array): Promise<string> =>
  sparaFil(val, { innehall, slag: 'dockor', contentType: GLB, av: dealerId });

/** Så öppnas spårkällan för ett jobb. Proven skickar in egna. */
export type OppnaSparkalla = (val: Val) => Sparkalla | Promise<Sparkalla>;
type Bakade = NonNullable<Awaited<ReturnType<typeof bakaRorelser>>>;
/** Raderna till `sparaProvbakning`. Tom när dockan inte får något prov. */
export type Provfiler = Parameters<typeof sparaProvbakning>[1]['rorelser'];

/** Paketets filer eller rader saknas eller är trasiga. Det är inget fel på dockan, så jobbet görs om och inget är sparat. */
const utanSpar = (): Jobbstopp => new Jobbstopp('lagring', { omtag: true });
/** Klassen lämnar aldrig innehall/rorelser, bara namnet. */
const arPaketfel = (fel: unknown): boolean => fel instanceof Error && fel.name === 'Paketfel';

/** Provets rörelser, i spelordning. */
async function lasProvet(val: Val, oppna: OppnaSparkalla): Promise<readonly Rorelse[]> {
  try {
    await kravRorelserna(val);
    const spar = await oppna(val);
    const rorelser: Rorelse[] = [];
    for (const rad of PROVETS_RADER) rorelser.push(...provenUr([rad], LISTA, await spar(rad, val.avbryt)).map(({ rorelse }) => rorelse));
    return rorelser;
  } catch (fel) {
    throw fel instanceof FilFel || arPaketfel(fel) ? utanSpar() : fel;
  }
}

/**
 * Bakar rörelseprovet för dockan, i minnet. Görs innan jobbet sparar något: saknas spåren är då varken versionen eller en fil kvar.
 * null när dockan inte klarar en av rörelserna. Ett annat fel fäller jobbet, som då går att köa om: ett nej om dockan hade suttit kvar.
 */
export const bakaProvet = async (val: Val, bakare: Bakare, oppna: OppnaSparkalla): Promise<Bakade | null> =>
  bakaRorelser(bakare, await lasProvet(val, oppna), val.avbryt);

/** Lägger de bakade rörelserna i det privata lagret, med personens märke. */
export async function sparaProvet(val: Val, dealerId: string, bakade: Bakade): Promise<Provfiler> {
  const filer: Provfiler[number][] = [];
  for (const [nr, { fil, rad }] of bakade.entries()) {
    const filId = await sparaFil(val, { innehall: fil, slag: 'rorelser', contentType: GZIP, av: dealerId });
    filer.push({ id: rorelseId(PROVETS_RADER[nr]!), version: 1, filId, rad });
  }
  return filer;
}

/**
 * Jobbets slut när dockan är färdig. Numret står i det sista framsteget, som skickas före sparandet, och läses därför i förväg.
 * Tog någon annan det emellan sparas inget, och jobbet görs om. Rörelseprovet sparas i samma transaktion som versionen.
 */
export async function medVersion(
  { hamtat: { personId }, db, framsteg }: Val, docka: Mottagning, provet: Provfiler, tal: Readonly<Record<string, number>>,
): Promise<Resultat> {
  const version = await lasDocknummer(db, docka);
  framsteg({ steg: 'klar', tal: { ...tal, version } });
  return {
    lage: 'klart',
    // Personens ja en gång till: det kan ha tagits tillbaka medan jobbet körde. Ordningen på låsen är person, dealer, filer.
    las: (tx) => medStopp(async () => {
      if (personId !== null) await kravPerson(tx, { personId, andamal: 'bygga', nu: new Date() });
      await taDealerlas(tx, docka.dealerId, 'ensamt');
    }),
    spara: (tx) => medStopp(async () => {
      if ((await taEmotDockversion(tx, docka)).version !== version) throw new Jobbstopp('databas', { omtag: true });
      if (provet.length === 0) return;
      await sparaProvbakning(tx, { dealerId: docka.dealerId, version, rorelser: provet }).catch((fel: unknown) => {
        // Versionen finns, så det som saknas är en av paketets rörelser.
        throw fel instanceof SakertFel && fel.kod === 'saknas' ? utanSpar() : fel;
      });
    }),
  };
}
