import { skrivJournal } from '@scout/grund-bolag';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { godkannGranskad, lasGranskning, sattBock, underkannDockversion } from '@scout/innehall-dockor/lagring';
import type { Granskasvar } from '../../../../../dockrutter.ts';
import { koaRorelserna } from '../../../../../gor-klara.ts';
import { personfilerOppna } from '../../../../../grind.ts';
import { ruttapp } from '../../../../../miljo.ts';
import { arId } from '../../../dealrar/indata.ts';
import { lasGranskafraga } from './indata.ts';

// En bock, Godkänn dealern eller Godkänn inte, för dockans senaste version. Samma fråga igen ger samma svar och skriver inget.
// Lagringen prövar versionen, bockarna, provet, grinden och personens ja under dealerns lås. Ett nytt godkännande köar jobbet som gör
// resten av rörelserna klara. Svaret bär varken konto eller person.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasGranskafraga },
  async ({ tx, aktor, delar, indata, nu, begaran }) => {
    const id = (delar.id ?? '').toLowerCase();
    if (!arId(id)) throw new KontoFel('saknas');
    const { version } = indata;
    const granskat = { dealerId: id, version, av: aktor.kontoId };
    const medGrind = { ...granskat, personfilerOppna: personfilerOppna(), nu };
    let godkand = false;
    if (indata.gor === 'bocka') {
      await sattBock(tx, { ...medGrind, del: indata.del });
      // Bocken gäller filerna som provet har nu. Visade skärmen andra kastas den, med resten av transaktionen.
      const provet = (await lasGranskning(tx, id))?.rorelser ?? [];
      if (provet.map(({ fil }) => fil).join() !== indata.filer.join()) throw new KontoFel('inaktuell');
    } else if (indata.gor === 'godkann') godkand = (await godkannGranskad(tx, medGrind)) === 'ny';
    else await underkannDockversion(tx, granskat);
    // Går jobbet inte att köa gäller godkännandet ändå. Kortet Rörelserna säger hur det står till, och har knappen.
    if (godkand) await koaRorelserna(tx, { dealerId: id, kontoId: aktor.kontoId, nu });
    // Kontots lås kommer efter personens, dealerns och filernas.
    await lasOmAktor(tx, aktor);
    if (godkand) {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'dealer.approved', slag: 'dealer', id, fore: null, efter: null, detalj: { version }, requestId: begaran,
      });
    }
    return svar(200, { dealer: { id }, version } satisfies Granskasvar);
  },
);
