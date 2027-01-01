import { JobbFel } from '@scout/grund-jobb';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { arPost } from '@scout/innehall-bord/kontroll';
import type { Gorklarsvar } from '../../../../../dockrutter.ts';
import { koaRorelserna } from '../../../../../gor-klara.ts';
import { ruttapp } from '../../../../../miljo.ts';
import { arId } from '../../indata.ts';

// Köar jobbet som gör dockans rörelser klara. Två tryck ger samma jobb. En filmdealer, en docka utan version och en vars person
// raderas ger samma saknas som ett okänt id. Ingen rad i journalen: jobbet bär kontot.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva',
    indata: (ra: unknown) => (arPost(ra) && Object.keys(ra).length === 0 ? true : null),
  },
  async ({ tx, aktor, delar, nu }) => {
    const dealerId = (delar.id ?? '').toLowerCase();
    if (!arId(dealerId)) throw new KontoFel('saknas');
    const svaret = await koaRorelserna(tx, { dealerId, kontoId: aktor.kontoId, nu });
    await lasOmAktor(tx, aktor);
    if (svaret.utfall === 'gar_inte') throw new KontoFel('inaktuell');
    if (svaret.utfall !== 'koat') throw new JobbFel(svaret.utfall);
    return svar(200, { jobb: svaret.jobb } satisfies Gorklarsvar);
  },
);
