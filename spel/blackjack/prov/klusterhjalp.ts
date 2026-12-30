// För proven av avbrott: en egen databasserver som provet startar om, och bordet i en process som provet dödar.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { egetKluster, startaBarn } from '@scout/prov-databas';
import { laggInFixtur } from '@scout/prov-fixtur';
import type { Kommandosvar } from './bordshjalp.ts';
import type { Uppdrag } from './bordsprocess.ts';
import { type Basval, provaBocker, type Riktigbas } from './databashjalp.ts';

const FIL = fileURLToPath(new URL('./bordsprocess.ts', import.meta.url));
/** En process startar, ansluter med TLS och svarar. Gränsen är för en lastad dator. */
const SVARSTID_MS = 30_000;

export type Klusterbas = Riktigbas & {
  /**
   * Samma pooler fungerar efteråt, som för en tjänst. snallt, som är förvalet, är en utrullning och hart ett strömavbrott.
   * På Windows är hart flera gånger långsammare: servern sparar då varje fil för sig innan den startar.
   */
  startaOm(satt?: 'snallt' | 'hart'): Promise<void>;
};

/** Fixturen i en server som bara det här provet har, och som sparar på riktigt. Den är dyr att starta: högst en per fil. */
export async function egenServer(t: TestContext, val?: Basval): Promise<Klusterbas> {
  const oppnad = provaBocker(t, val);
  const kluster = await egetKluster(t);
  const databas = await kluster.nyDatabas();
  oppnad(() => databas.admin, () => kluster.stang());
  await laggInFixtur(databas.admin);
  return {
    admin: databas.admin, som: (roll, poolval) => databas.som(roll, poolval), adress: (roll) => databas.adress(roll), ca: databas.ca,
    startaOm: (satt) => kluster.startaOm(satt),
  };
}

export type Bordsprocess = {
  /** Svaret på uppdraget. Ett nej kastas med bordets kod, så att nekas() kan pröva det. */
  svar<T = Kommandosvar>(): Promise<T>;
  /** Väntar tills processen står vid sitt stopp. Svaret är vad anslutningen gör: idle in transaction, eller idle efter COMMIT. */
  stannar(): Promise<string>;
  /** Dödar processen, och väntar tills servern har rullat tillbaka det som den höll i och släppt låsen. */
  doda(): Promise<void>;
};

let antal = 0;
/** Bordet i en egen process, som spelserver och med sin egen slump. */
export function startaProcess(t: TestContext, bas: Riktigbas, uppdrag: Omit<Uppdrag, 'namn'>): Bordsprocess {
  const namn = `bordsprocess-${++antal}`;
  const barn = startaBarn(t, FIL, {
    env: { ADRESS: bas.adress('spelserver'), CA: bas.ca, UPPDRAG: JSON.stringify({ ...uppdrag, namn } satisfies Uppdrag) },
  });
  const rad = (): Promise<string> => barn.rad(/^(?:svar|nej|stannar)\b/, SVARSTID_MS);
  const anslutningar = async (): Promise<(string | null)[]> => {
    const { rows } = await bas.admin.query<{ state: string | null }>(
      'SELECT state FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1', [namn],
    );
    return rows.map(({ state }) => state);
  };
  return {
    async svar<T>() {
      const text = await rad();
      if (!text.startsWith('svar ')) throw Object.assign(new Error(`Processen svarade: ${text}`), { code: text.replace(/^nej /, '') });
      return JSON.parse(text.slice('svar '.length)) as T;
    },
    async stannar() {
      assert.equal(await rad(), 'stannar', 'processen kom förbi sitt stopp');
      const [laget, ...fler] = await anslutningar();
      assert.ok(laget && fler.length === 0, 'processen har en enda anslutning');
      return laget;
    },
    async doda() {
      await barn.doda();
      const slut = performance.now() + 10_000;
      while ((await anslutningar()).length > 0) {
        assert.ok(performance.now() < slut, 'den dödade processens anslutning är kvar efter tio sekunder');
        await vanta(10);
      }
    },
  };
}
