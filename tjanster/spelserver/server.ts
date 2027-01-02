// Dörren @scout/tjanster-spelserver. Kopplar ihop ingress, databaspool, speltyp, kanal och rutter, utan att läsa miljön.
// Den enda filen med createServer. Allt är de riktiga delarna: den som når dörren kan inte byta ut kanalen eller en rutt.
import http from 'node:http';
import type { Databaspool } from '@scout/grund-databas';
import type { Ingress } from '@scout/grund-ingress';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { skapaKanaltjanst } from './kanal/tjanst.ts';
import { skapaKanal } from './kanal/ursprung.ts';
import { rutter } from './rutter.ts';
import { speltyp } from './spellista.ts';
import type { Klocka, Logga, Spritesval } from './typer.ts';
import { kopplaServer, type Spelserver } from './uppgradering.ts';

export type { Bindning, Halsa, Spritesval } from './typer.ts';
export type { Spelserver } from './uppgradering.ts';

/** Det som inte har rätt form blir null, så att en trasig inställning aldrig står i ett svar. */
const hex = (varde: string | null, langd: number): string | null =>
  typeof varde === 'string' && varde.length === langd && /^[0-9a-f]+$/i.test(varde) ? varde.toLowerCase() : null;

/** Öppnar ingen port och stänger aldrig poolen: det gör den som skapade den. */
export function skapaSpelserver(beroenden: {
  ingress: Ingress;
  pool: Databaspool;
  slump: RandomPort;
  klocka: Klocka;
  commit: string | null;
  karnsumma: string | null;
  logga?: Logga;
  /** Utan den skickas inga bordsbilder. */
  sprites?: Spritesval | null;
}): Spelserver {
  const { ingress, pool, slump, klocka, logga = () => {}, sprites = null } = beroenden;
  const tjanst = skapaKanaltjanst({
    kanal: skapaKanal({ ingress, pool, klocka, logga }),
    pool, typ: speltyp('blackjack'), slump, klocka, logga, sprites,
    commit: hex(beroenden.commit, 40), karnsumma: hex(beroenden.karnsumma, 64),
  });
  return kopplaServer(http.createServer(), ingress, tjanst, rutter(tjanst));
}
