import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BolagsFelKod } from '@scout/grund-bolag';
import type { SpelarkontoKod } from '@scout/grund-planbok/konto';
import type { FelKod } from '@scout/grund-publicering';
import { felmening } from '../delar/felmening.ts';
import { skicka } from '../delar/skicka.ts';
import { bolagsfel } from '../texter/fel/bolag.ts';
import { feltext } from '../texter/fel/konto.ts';
import { publiceringsfel } from '../texter/fel/publicering.ts';
import { spelarkontofel } from '../texter/fel/spelarkonto.ts';

/** Koderna skrivna en gång till. Typen fäller en kod som saknas här, och provet en som saknas bland texterna. */
const KODER = {
  bolag: Object.keys({
    nekad: 0, saknas: 0, inaktuell: 0, sista_admin: 0, finns: 0, adress_upptagen: 0, borttaget: 0, ogiltigt: 0, lagring: 0,
  } satisfies Record<BolagsFelKod, 0>),
  publicering: Object.keys({
    nekad: 0, saknas: 0, inaktuell: 0, nyckel_anvand: 0, scout_paus: 0, radering_paus: 0, opublicerat: 0, borttaget: 0, adress_upptagen: 0,
    fel_namn: 0, scen_ej_tilldelad: 0, scen_ej_godkand: 0, for_manga_namn: 0, ogiltigt: 0, lagring: 0,
  } satisfies Record<FelKod, 0>),
  spelarkonto: Object.keys({ upptaget: 0, finns: 0, saknas: 0, stangt: 0, pagaende_spel: 0, nekad: 0 } satisfies Record<SpelarkontoKod, 0>),
};
const DELAR: readonly { egna: Readonly<Record<string, string>>; koder: readonly string[] }[] = [
  { egna: bolagsfel, koder: KODER.bolag },
  { egna: publiceringsfel, koder: KODER.publicering },
  { egna: spelarkontofel, koder: KODER.spelarkonto },
];

test('varje kod går igenom skicka och får en egen mening, aldrig den allmänna', async () => {
  const allman = feltext({ kod: 'okant' }, 'sv');
  for (const { egna, koder } of DELAR) {
    assert.deepEqual(Object.keys(egna).sort(), [...koder].sort());
    const meningar = await Promise.all(koder.map(async (kod) => {
      const utfall = await skicka('/api/prov', {}, () => null, { hamta: (async () => Response.json({ kod }, { status: 409 })) as typeof fetch });
      assert.deepEqual(utfall, { ok: false, kod });
      return felmening(egna)({ kod });
    }));
    for (const text of meningar) assert.match(text, /^\p{Lu}.{10,}\.$/u);
    assert.equal(new Set([...meningar, allman]).size, koder.length + 1, 'två koder har samma mening');
  }
});

test('en kod utan egen mening får kontots, och en okänd den allmänna', () => {
  const mening = felmening(bolagsfel);
  assert.equal(mening({ kod: 'ej_inloggad' }), feltext({ kod: 'ej_inloggad' }, 'sv'));
  assert.equal(mening({ kod: 'for_manga', vanta: 900 }), feltext({ kod: 'for_manga', vanta: 900 }, 'sv'));
  for (const kod of ['', 'PRIVAT TEXT', 'toString', '__proto__', 'okant']) assert.equal(mening({ kod }), feltext({ kod: 'okant' }, 'sv'), kod);
});
