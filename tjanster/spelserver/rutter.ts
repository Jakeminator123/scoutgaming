// De sex vägarna över HTTP. Varje rad är skapad med skyddad() eller oppen(). Uppgraderingen går genom kanal/anslutning.ts.
import { oppen, skyddad } from '@scout/grund-konton/kanal';
import { svaraBokforing } from './bokkontroll.ts';
import { kommandokanal, svaraKommando } from './kanal/kommando.ts';
import { svaraBolagsbevis, svaraSkobevis } from './skobevis.ts';
import { speltyp } from './spellista.ts';
import type { Kanaltjanst, Rutt } from './typer.ts';

export function rutter(tjanst: Kanaltjanst): readonly Rutt[] {
  const { kanal } = tjanst;
  const { felkoder } = speltyp('blackjack');
  return [
    {
      slag: 'halsa',
      // klar står i svaret men ändrar inte statusen: annars hade värden startat om servern vid ett kort databasfel.
      verk: oppen(async () => {
        const halsa = tjanst.halsa();
        return Response.json(halsa, { status: halsa.lever ? 200 : 503 });
      }),
    },
    {
      slag: 'version',
      verk: oppen(async () => {
        const { commit, coreSha } = tjanst.halsa();
        return Response.json({ schemaVersion: 1, commitSha: commit, coreSha }, { status: commit === null ? 503 : 200 });
      }),
    },
    // Varje svar till spelaren har en kod ur kontraktet, också när sessionen inte gick att läsa.
    { slag: 'kommando', verk: skyddad(kommandokanal(kanal), { yta: 'player' }, svaraKommando(tjanst, felkoder)) },
    { slag: 'skobevis', verk: skyddad(kanal, { yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' }, svaraSkobevis(tjanst)) },
    // Bolaget prövas av tjänsten mot bordets rad, för kravet bär bara ytan.
    { slag: 'bolagsbevis', verk: skyddad(kanal, { yta: 'operator' }, svaraBolagsbevis(tjanst)) },
    // Samma krav som sidan /chef, där svaret visas.
    { slag: 'bocker', verk: skyddad(kanal, { yta: 'scout', vy: 'chef', ratt: 'oversikt.lasa' }, svaraBokforing(tjanst)) },
  ];
}
