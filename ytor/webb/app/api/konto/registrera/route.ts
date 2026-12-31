import { KontoFel, oppen, registreraSpelare } from '@scout/grund-konton';
import { skapaSpelare } from '@scout/grund-planbok/konto';
import { app, pool } from '../../../../miljo.ts';
import { webbsprak } from '../../../../texter/sprak.ts';
import { lasRegistreringsbolag } from '../../../logga-in/registrera/bolaget.ts';
import { lasInloggning, STORST } from '../indata.ts';

// Bolaget tas ur adressen och startkrediten ur databasens funktion, aldrig ur kroppen. Taken för försök räknas i grund/konton.
// Alla värden för bolag läses: två värden, ett tomt och ett felskrivet är ett nej före databasen, aldrig Scout.
export const POST = oppen(app(), { slag: 'skriv', sok: ['bolag'], indata: lasInloggning, storst: STORST }, async ({ indata, sok, begaran }) => {
  const bolag = await lasRegistreringsbolag(pool, sok.getAll('bolag'));
  if (!bolag) throw new KontoFel('saknas');
  return registreraSpelare(app(), { ...indata, sprak: webbsprak(begaran.headers), bolagId: bolag.id, begaran }, skapaSpelare);
});
