// Bakgrunderna i databasen. Bara för servern. Rollen studio skriver, och en sparad bakgrund ändras aldrig.
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { type Fil, FilFel, lasFil } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import type { Bakgrund, Bakgrundsvisning, UtanFiler } from './format.ts';
import { provaBakgrund, provaEgenBakgrund, provaLicens } from './kontroll.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Ett slumpat uuid, version 4. Startinnehållets id:n är uträknade (version 8), och en egen rad får aldrig ta ett av dem. */
const SLUMPAT = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** `filer` är id:n i studio.assets. En färg och studion har inga filer. */
export type NyBakgrund = Omit<Bakgrund, 'visning'> & {
  readonly visning: UtanFiler<Bakgrundsvisning>;
  readonly filer: { readonly bild: string; readonly telefonbild: string | null } | null;
};

/** Fälten som kontrollen läser. Adresserna finns inte än, så filernas id:n står i deras ställe. */
function somBakgrund({ filer, ...bakgrund }: NyBakgrund): unknown {
  if (filer === null) return bakgrund;
  const telefonbild = filer.telefonbild === null ? null : `/${filer.telefonbild}`;
  return { ...bakgrund, visning: { ...bakgrund.visning, bild: `/${filer.bild}`, telefonbild } };
}

type Bildpar = { readonly bild: string; readonly telefonbild: string | null };

/** Låser filerna tills raden är sparad. En okänd eller raderad fil, och en av fel slag, ger FilFel saknas. */
async function lasFilerna(tx: Tx, filer: Bildpar | null): Promise<readonly Fil[]> {
  const filid = filer === null ? [] : [filer.bild, filer.telefonbild].filter((en) => en !== null);
  return lasFilerForPekare(tx, filid.map((en) => ({ id: en, slag: 'bakgrunder' })));
}

/** Radens tretton fält, från kind till brightness, i samma ordning som i frågorna. `bilder` är filernas id:n eller deras avtryck. */
function falten(
  { namn, visning, ursprung }: { namn: string; visning: UtanFiler<Bakgrundsvisning>; ursprung: EgenBakgrund['ursprung'] | null },
  bilder: Bildpar | null,
): readonly unknown[] {
  const bild = 'horisont' in visning ? visning : null;
  const rum = visning.slag === 'rum' ? visning : null;
  return [
    visning.slag, namn, visning.slag === 'farg' ? visning.farg : null, bilder?.bild ?? null, bilder?.telefonbild ?? null,
    ursprung?.licens ?? null, ursprung?.kalla ?? null, bild?.ljus ? JSON.stringify(bild.ljus) : null, bild?.horisont ?? null,
    rum?.vridning ?? null, rum?.speglad ?? null, bild?.oskarpa ?? null, bild?.ljusstyrka ?? null,
  ];
}

/**
 * Samma bakgrund en gång till ger `fanns`. En brist ger felet ogiltigt, annat innehåll på samma id ger inaktuell, och en
 * raderad fil ger FilFel saknas.
 */
export async function sparaBakgrund(tx: Tx, bakgrund: NyBakgrund): Promise<'ny' | 'fanns'> {
  // Databasens id är ett uuid. Prövas här, eftersom ett fel i en fråga fäller hela transaktionen.
  if (provaBakgrund(somBakgrund(bakgrund)).length > 0 || !UUID.test(bakgrund.id)) throw new SakertFel('ogiltigt', 422);
  const { id, namn, visning, ursprung, filer } = bakgrund;
  await lasFilerna(tx, filer);
  const varden = [id, ...falten({ namn, visning, ursprung }, filer)];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.backgrounds
      (id, kind, label, colour, asset_id, mobile_asset_id, licence, source, light, horizon, rotation, mirrored, blur, brightness)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';

  // Databasen jämför, så att talen är avrundade på samma sätt på båda sidor.
  const { rows } = await tx.query<{ samma: boolean }>(
    `SELECT (kind, label, colour, asset_id, mobile_asset_id, licence, source, light, horizon, rotation, mirrored, blur, brightness)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::uuid, $6::uuid, $7::text, $8::text, $9::jsonb, $10::real,
        $11::real, $12::boolean, $13::real, $14::real) AS samma
    FROM studio.backgrounds WHERE id = $1`,
    varden,
  );
  if (!rows[0]?.samma) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/** `borttagen` är en fil som raden pekar på men som är raderad eller på väg bort. Null är ingen fil alls. */
export type Bakgrundsfil = Fil | 'borttagen' | null;

async function filen(db: Las, id: string | null): Promise<Bakgrundsfil> {
  if (id === null) return null;
  try {
    return await lasFil(db, id);
  } catch (fel) {
    if (fel instanceof FilFel && fel.kod === 'saknas') return 'borttagen';
    throw fel;
  }
}

/**
 * Bakgrundens namn och filer. `saknarLicens` är sant bara för en bild, och då går den inte att lägga ut. Null i stället för
 * svaret: raden finns inte.
 */
export async function lasBakgrundsfiler(
  db: Las,
  id: string,
): Promise<{ namn: string; saknarLicens: boolean; bild: Bakgrundsfil; telefonbild: Bakgrundsfil } | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query<{ label: string; saknar: boolean; asset_id: string | null; mobile_asset_id: string | null }>(
    `SELECT label, kind IN ('rum', 'platt') AND licence IS NULL AS saknar, asset_id, mobile_asset_id FROM studio.backgrounds WHERE id = $1`,
    [id],
  );
  const [rad] = rows;
  if (!rad) return null;
  return {
    namn: rad.label, saknarLicens: rad.saknar, bild: await filen(db, rad.asset_id), telefonbild: await filen(db, rad.mobile_asset_id),
  };
}

// Biblioteket: utvecklarens egna bakgrunder. Bara det som står härunder nämner kolumnen created_by, som kom med databasfil 073. -----

/** En bakgrund som en utvecklare har lagt till. Det är alltid en bild. Licensen får saknas, och då går den inte att lägga ut. */
export type EgenBakgrund = {
  readonly id: string;
  readonly namn: string;
  readonly visning: UtanFiler<Extract<Bakgrundsvisning, { slag: 'rum' | 'platt' }>>;
  readonly ursprung: { readonly kalla: string; readonly licens: string | null };
};

/** Bara bakgrundens egna fält, så att kontrollen nekar allt annat som följer med i visningen och ursprunget. */
const egen = ({ id, namn, visning, ursprung }: EgenBakgrund): EgenBakgrund => ({ id, namn, visning, ursprung });

/**
 * Sparar en egen bakgrund åt kontot `skapadAv`. `filer` är id:n i studio.assets, och filerna ska ligga i det publika lagret.
 * Samma bakgrund från samma konto en gång till ger `fanns`. Annat innehåll, en annan fil eller ett annat konto på samma id ger
 * inaktuell. En brist, ett id som inte är slumpat och en fil i ett annat lager ger ogiltigt, och en raderad fil FilFel saknas.
 */
export async function sparaEgenBakgrund(tx: Tx, ny: EgenBakgrund & { filer: Bildpar; skapadAv: string }): Promise<'ny' | 'fanns'> {
  const { filer, skapadAv } = ny;
  // Prövas här, eftersom ett fel i en fråga fäller hela transaktionen.
  const idna = [skapadAv, filer.bild, ...(filer.telefonbild === null ? [] : [filer.telefonbild])];
  if (provaEgenBakgrund(egen(ny)).length > 0 || !SLUMPAT.test(ny.id) || !idna.every((en) => UUID.test(en))) {
    throw new SakertFel('ogiltigt', 422);
  }
  if ((await lasFilerna(tx, filer)).some(({ store }) => store !== 'public')) throw new SakertFel('ogiltigt', 422);

  const varden = [ny.id, ...falten(ny, filer), skapadAv];
  // Sparar någon annan samma id just nu väntar satsen tills den raden är sparad eller borta.
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.backgrounds
      (id, kind, label, colour, asset_id, mobile_asset_id, licence, source, light, horizon, rotation, mirrored, blur, brightness, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';
  if (!(await arSamma(tx, varden, 'b.asset_id::text, b.mobile_asset_id::text'))) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/**
 * Är bakgrunden redan sparad av samma konto, med samma fält och samma bilder? `avtryck` är bildernas sha256. Filernas id:n är nya
 * vid varje försök och jämförs därför inte. Sant också när en bild har raderats efteråt: raden är sparad.
 */
export async function harEgenBakgrund(db: Las, val: EgenBakgrund & { avtryck: Bildpar; skapadAv: string }): Promise<boolean> {
  if (provaEgenBakgrund(egen(val)).length > 0 || !SLUMPAT.test(val.id) || !UUID.test(val.skapadAv)) return false;
  return arSamma(db, [val.id, ...falten(val, val.avtryck), val.skapadAv], 'bild.sha256, telefon.sha256');
}

/** Databasen jämför, så att talen är avrundade på samma sätt på båda sidor. `bilder` är de två kolumnerna som $5 och $6 jämförs med. */
async function arSamma(db: Las, varden: readonly unknown[], bilder: string): Promise<boolean> {
  const { rows } = await db.query<{ samma: boolean }>(
    `SELECT (b.kind, b.label, b.colour, ${bilder}, b.licence, b.source, b.light, b.horizon, b.rotation, b.mirrored, b.blur, b.brightness,
        b.created_by)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::real,
        $11::real, $12::boolean, $13::real, $14::real, $15::uuid) AS samma
    FROM studio.backgrounds b
    LEFT JOIN studio.assets bild ON bild.id = b.asset_id
    LEFT JOIN studio.assets telefon ON telefon.id = b.mobile_asset_id
    WHERE b.id = $1`,
    varden,
  );
  return rows[0]?.samma === true;
}

/**
 * Fyller i licensen på en bild som saknar den. Det går en gång: samma licens igen ger `oforandrat`, och en annan ger felet
 * inaktuell. En okänd rad ger saknas. En färg och studion har ingen licens och ger ogiltigt, som en licens med en brist.
 */
export async function sattLicens(tx: Tx, { id, licens }: { id: string; licens: string }): Promise<'sparat' | 'oforandrat'> {
  if (provaLicens(licens).length > 0) throw new SakertFel('ogiltigt', 422);
  if (!UUID.test(id)) throw new SakertFel('saknas', 404);
  // Fyller någon annan i den just nu väntar satsen och prövar sedan villkoret igen.
  const { rows: satta } = await tx.query(
    `UPDATE studio.backgrounds SET licence = $2 WHERE id = $1 AND licence IS NULL AND kind IN ('rum', 'platt') RETURNING id`,
    [id, licens],
  );
  if (satta.length > 0) return 'sparat';
  const { rows } = await tx.query<{ kind: string; licence: string | null }>('SELECT kind, licence FROM studio.backgrounds WHERE id = $1', [id]);
  const [rad] = rows;
  if (!rad) throw new SakertFel('saknas', 404);
  if (rad.kind !== 'rum' && rad.kind !== 'platt') throw new SakertFel('ogiltigt', 422);
  if (rad.licence !== licens) throw new SakertFel('inaktuell', 409);
  return 'oforandrat';
}
