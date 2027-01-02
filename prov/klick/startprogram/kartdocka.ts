// En egen docka på studions karta, så att Beställ ett klipp går att prova på den egna datorn utan en ny docka. Hon har en version
// och varje rörelse i listan färdig utom en, men inga filer i lagret: hon går inte att spela, och ett jobb som dealerworkern tar för
// henne slutar som Gick inte. Ägarens rörelsepaket öppnas aldrig: bara rader läggs in.
import { createHash, randomUUID } from 'node:crypto';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { filsokvag, registreraFil } from '@scout/grund-filer';
import { skapaDealer, sparaBakning, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { RIGGNAMN } from '@scout/innehall-rigg/format';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import type { Klippkort } from '@scout/innehall-rorelsescheman/format';
import { lasDealernsRorelser, sparaDirektiv } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import { PROVKORTET } from './provklipp.ts';

/** Aldrig en verklig persons namn. `direktiv` står på kortet som inte är färdigt. */
export const KARTDOCKAN = { namn: 'Provdocka på kartan', direktiv: 'Lägger kortet mjukt' } as const;
/** Måtten som dockan och hennes rörelser sägs vara gjorda med. */
export const KARTDOCKANS_MATT = { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' };

const { handling, plats, hand, kort } = PROVKORTET;
/** Kort 1 till plats 2, som en hel giv: rörelsen finns i listan, men dockan har den inte färdig. */
const KORTET: Klippkort = { handling, mal: { plats, hand, kort }, fran: SKON, till: SKON };
const arKortet = ({ handling: gor, mal, fran, till }: Klippkort): boolean =>
  gor === handling && mal.plats === plats && mal.hand === hand && mal.kort === kort && fran === SKON && till === SKON;

/** En rad i registret utan en fil i lagret. */
export async function filradUtanFil(tx: Tx, slag: 'dockor' | 'rorelser'): Promise<string> {
  const [id, contentType] = [randomUUID(), slag === 'dockor' ? 'model/gltf-binary' : 'application/gzip'];
  const sha256 = createHash('sha256').update(id).digest('hex');
  await registreraFil(tx, { id, slag, store: 'blob', path: filsokvag(slag, id, sha256, contentType), sha256, bytes: 4, contentType, personId: null });
  return id;
}

/**
 * Kräver startinnehållet med dockans lista och riggen, och läggs in en gång per databas. `pool` har rollen studio eller är ägarens.
 * Svaret är dockan och rörelsen som inte är färdig för henne.
 */
export const laggInKartdockan = (pool: Databaspool): Promise<{ dealerId: string; version: number; ogjord: { id: string; version: number } }> =>
  transaktion(pool, async (tx) => {
    const dockans = await lasDockansLista(tx);
    if (!dockans) throw new Error('Dockans lista är inte inlagd, så kartdockan har inga rörelser.');
    const listan = (await lasDealernsRorelser(tx, dockans)).flatMap(({ klipp, kort: ligger, listans }) =>
      (klipp.slag === 'rorelse' && ligger && listans !== null ? [{ id: klipp.id, version: klipp.version, ogjord: arKortet(ligger) }] : []));
    const [ogjord, ...fler] = listan.filter((en) => en.ogjord);
    if (!ogjord || fler.length > 0) throw new Error('Listan ska ha en enda rörelse på kortet som kartdockan inte har färdigt.');
    const { rows: [rigg] } = await tx.query<{ id: string }>('SELECT id FROM studio.rigs WHERE name = $1 LIMIT 1', [RIGGNAMN]);
    if (!rigg) throw new Error('Riggen är inte inlagd, så kartdockan går inte att lägga in.');

    const [dealerId, version] = [randomUUID(), 1];
    await skapaDealer(tx, { id: dealerId, namn: KARTDOCKAN.namn, slag: 'docka', person: null, agare: 'scout' });
    const [kalla, dator, telefon] = [await filradUtanFil(tx, 'dockor'), await filradUtanFil(tx, 'dockor'), await filradUtanFil(tx, 'dockor')];
    await sparaDockversion(tx, { dealerId, version, riggId: rigg.id, kalla, dator, telefon, kallhojdMm: 1750, rad: KARTDOCKANS_MATT });
    const rorelser = [];
    for (const { id, version: rorelsens } of listan.filter((en) => !en.ogjord)) {
      rorelser.push({ id, version: rorelsens, filId: await filradUtanFil(tx, 'rorelser'), rad: KARTDOCKANS_MATT });
    }
    await sparaBakning(tx, { dealerId, version, bakning: 1, rorelser });
    await sparaDirektiv(tx, { dealerId, kort: KORTET, beskrivning: KARTDOCKAN.direktiv, stamning: null, lugn: false, revision: null });
    return { dealerId, version, ogjord: { id: ogjord.id, version: ogjord.version } };
  });
