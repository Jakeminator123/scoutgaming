// Det som ta-emot-docka och latta-varianter har gemensamt: dealerns person, och versionen som jobbet slutar med.
import { lasDocknummer, type Mottagning, taEmotDockversion } from '@scout/innehall-dockor/lagring';
import { dealerbevis, kravPerson, taDealerlas } from '@scout/innehall-personer/lagring';
import { Jobbstopp, type Resultat } from '../typer.ts';
import { medStopp, skriv, sparaFil, type Val } from './filer.ts';

/** Filtypen på varje docka. */
const GLB = 'model/gltf-binary';

/** Jobbets person ska vara dealerns, och ha sagt ja. Utan person på jobbet får dealern inte ha någon. */
export async function kravDealer({ hamtat: { personId }, db }: Val, dealerId: string): Promise<void> {
  const bevis = await skriv(db, (tx) => dealerbevis(tx, { dealerId, andamal: 'bygga', nu: new Date() }));
  if ((bevis === null) !== (personId === null)) throw new Jobbstopp('underlag');
}

export const sparaDocka = (val: Val, dealerId: string, innehall: Uint8Array): Promise<string> =>
  sparaFil(val, { innehall, slag: 'dockor', contentType: GLB, av: dealerId });

/**
 * Jobbets slut när dockan är färdig. Numret står i det sista framsteget, som skickas före sparandet, och läses därför i förväg.
 * Tog någon annan det emellan sparas inget, och jobbet görs om.
 */
export async function medVersion({ hamtat: { personId }, db, framsteg }: Val, docka: Mottagning, tal: Readonly<Record<string, number>>): Promise<Resultat> {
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
    }),
  };
}
