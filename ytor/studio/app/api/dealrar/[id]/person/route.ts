import { skrivJournal } from '@scout/grund-bolag';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasDealrarUtanPerson, lasDockor, lasInlamnade, sattDealerperson } from '@scout/innehall-dockor/lagring';
import { PersonFel } from '@scout/innehall-personer/fel';
import { knytPerson, kravPerson, sparaUnderlag, taDealerlas } from '@scout/innehall-personer/lagring';
import type { Dealersvar } from '../../../../../dealerrutter.ts';
import { ruttapp } from '../../../../../miljo.ts';
import { kravGrind } from '../../../filregler.ts';
import { arId, lasKnytning } from '../../indata.ts';

// Rättar en dealer som fick svaret att ingen person syns: en docka eller en filmdealer får sin person, och filerna märks. Samma
// fråga igen ändrar inget. En okänd dealer och en okänd person ger samma svar.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasKnytning },
  async ({ tx, aktor, delar, indata: { person: personId }, nu, begaran }) => {
    kravGrind(personId);
    const id = (delar.id ?? '').toLowerCase();
    if (!arId(id)) throw new PersonFel('saknas');
    // Personens lås före dealerns. Under dealerns eget lås hinner ingen lämna in en ny fil till den.
    await kravPerson(tx, { personId, andamal: 'bygga', nu });
    await taDealerlas(tx, id, 'ensamt');
    const utan = (await lasDealrarUtanPerson(tx)).find((dealer) => dealer.id === id);
    const inlamnade = utan ? await lasInlamnade(tx, id) : [];
    // Jobbet avgör om en fil blir dealerns. Knyts dealern innan vet ingen vart filen ska, och raderingen når den inte.
    if (inlamnade.some(({ lage }) => lage === 'vantar')) throw new KontoFel('inaktuell');
    // En filmdealer finns utan film. En docka utan både version och fil har inget att knyta.
    if (utan?.slag === 'docka' && inlamnade.length === 0 && !(await lasDockor(tx)).find((docka) => docka.id === id)?.version) throw new KontoFel('inaktuell');
    // Står dealern inte i listan skrivs inget. Har den redan just den här personen är svaret ändå ja, och annars nej.
    await knytPerson(tx, { dealerIds: [id], personId, nu }, utan ? sattDealerperson : async () => {});
    // Knytningen märker bara dealerns egna filer. En nekad fil är ingen dels, men den visar samma person och ska raderas med den.
    const slag = utan?.slag === 'film' ? 'film' : 'scan';
    for (const { fil, lage } of inlamnade) if (lage === 'utanfor') await sparaUnderlag(tx, { personId, filId: fil, slag });
    await lasOmAktor(tx, aktor);
    if (utan) {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'dealer.person_linked', slag: 'dealer', id, fore: null, efter: null, detalj: { personId }, requestId: begaran,
      });
    }
    return svar(200, { dealer: { id } } satisfies Dealersvar);
  },
);
