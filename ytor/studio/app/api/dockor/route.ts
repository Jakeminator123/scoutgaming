import { skrivJournal } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { koa, lasJobb } from '@scout/grund-jobb';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasDockor, sattDealerperson, skapaDealer } from '@scout/innehall-dockor/lagring';
import { knytPerson, kravPerson, taDealerlas } from '@scout/innehall-personer/lagring';
import type { Docksvaret } from '../../../dockrutter.ts';
import { ruttapp } from '../../../miljo.ts';
import { kravGrind } from '../filregler.ts';
import { dockmal, kravDockfiler } from './filer.ts';
import { lasDockfraga } from './indata.ts';

type Jobb = Awaited<ReturnType<typeof lasJobb>>[number];

/**
 * Jobbet för målet: det som är öppet, det som redan har svarat, eller ett nytt. Dealerns lås är taget, så två tryck står i kö.
 * duger säger om svaret som finns räcker.
 */
async function jobbetFor(tx: Tx, val: Parameters<typeof koa>[1], duger: (senaste: Jobb) => boolean): Promise<string> {
  const senaste = (await lasJobb(tx, { typ: val.typ, mal: val.mal })).at(-1);
  const oppet = (senaste?.lage === 'queued' || senaste?.lage === 'running') && senaste.avbrottBegart === null;
  if (senaste && (oppet || (senaste.lage === 'succeeded' && duger(senaste)))) return senaste.id;
  return (await koa(tx, val)).jobb.id;
}

// Tar emot en uppladdad docka: dealern, dess person och jobbet som prövar filen. Samma fråga igen ger samma dealer och samma jobb.
// Namnet står bara i dealerns egen rad, och svaret bär bara id:n.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasDockfraga },
  async ({ tx, aktor, indata: { id, namn, fil: filId, person: personId, bilder, handprofil }, nu, begaran }) => {
    // Grinden före allt som läser: nejet är detsamma vare sig personen finns eller inte.
    kravGrind(personId);
    // Låsen tas i ordningen person, dealer, filer och konto.
    const person = personId === null ? null : await kravPerson(tx, { personId, andamal: 'bygga', nu });
    const { utfall } = await skapaDealer(tx, { id, namn, slag: 'docka', person: null, agare: 'scout' });
    await taDealerlas(tx, id, 'ensamt');
    const dockor = await lasDockor(tx);
    // En docka som redan finns byter aldrig svar på frågan om en person syns. Det gör bara rutten som knyter.
    if (utfall === 'fanns' && dockor.find((docka) => docka.id === id)?.medPerson !== (personId !== null)) throw new KontoFel('inaktuell');
    if (personId !== null) await knytPerson(tx, { dealerIds: [id], personId, nu }, sattDealerperson);
    const { sha256: avtryck } = await kravDockfiler(tx, {
      dealerId: id, filId, personId, bilder, andraDealrar: dockor.map((docka) => docka.id).filter((annan) => annan !== id),
    });
    await lasOmAktor(tx, aktor);

    const gemensamt = { bestallning: null, person, efter: null, skapadAv: aktor.kontoId, nu };
    // Kände jobbet inte igen händerna görs det om först när någon har valt storlek. Kom svaret aldrig fram görs det om direkt.
    const jobbId = await jobbetFor(
      tx,
      { ...gemensamt, typ: 'ta-emot-docka', payload: { handprofil }, mal: dockmal(id, filId) },
      ({ framsteg }) => framsteg !== null && (handprofil === null || framsteg.steg !== 'handstorlek'),
    );
    // Dealern står i jobbet, så att steg 2 kan säga hur det gick med dockans bilder.
    for (const bild of bilder) {
      await jobbetFor(tx, { ...gemensamt, typ: 'tvatta-bild', payload: { dealer: id }, mal: `person/${personId}/fil/${bild}` }, () => true);
    }
    if (utfall === 'ny') {
      const rad = { operatorId: null, aktor, slag: 'dealer', id, fore: null, efter: null, requestId: begaran } as const;
      const filen = { filId, avtryck, filslag: 'docka' };
      await skrivJournal(tx, { ...rad, handling: 'dealer.received', detalj: { ...filen, personId, jobbId } });
      if (personId === null) await skrivJournal(tx, { ...rad, handling: 'dealer.person_denied', detalj: filen });
    }
    return svar(200, { dealer: { id }, jobb: { id: jobbId } } satisfies Docksvaret);
  },
);
