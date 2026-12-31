// Publicera en ny version av ett spel: versionen, pekaren och journalen i en transaktion.
import { type Aktor, lasJournal } from '@scout/grund-bolag';
import { kanoniskJson, type Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import type { Granser, Regelprov, Scenprov, Spel, Tider } from '../typer.ts';
import { kravNyckel, kravRevision, kravSpel, oppnaBolag, sparaSpel, STORSTA_VERSION, tolkaId } from './gemensamt.ts';
import { sparaLage } from './lage.ts';

type Regler = Pick<Regelprov, 'spel' | 'sprak' | 'granser' | 'tider'>;
type Bolagsval = { backgroundId: string | null; tableDesignId: string | null };

/**
 * backgroundId och tableDesignId är bolagets val, och null visar scenens egen. Är bolagets bord sparat (ownTableDesignId)
 * och scenen densamma ligger det kvar med tableDesignId null, och kommer tillbaka när formen passar igen. Bara ett bord
 * med id, också scenens eget, eller en annan scen släpper det.
 *
 * Med oppna öppnas ett spel som aldrig har varit öppet eller pausat, alltså ett utkast. Alla andra lägen är orörda: dem
 * ändrar bara sattLage. Scout öppnar så bara i sitt eget bolag.
 *
 * Raderingens paus gäller dealern som togs bort. Får spelet en annan dealer blir pausen den som gällde före raderingen: Scouts
 * om Scout hade pausat spelet, annars bolagets egen. Sedan går det att öppna med sattLage, av den som får häva den pausen.
 * Med samma dealer står raderingens paus kvar.
 */
export async function publiceraVersion(
  tx: Tx,
  aktor: Aktor,
  begaran: {
    operatorId: string;
    gameId: string;
    expectedRevision: number;
    regelprov: Regelprov;
    scenprov: Scenprov;
    backgroundId: string | null;
    tableDesignId: string | null;
    /** Öppnar spelet om det aldrig har varit öppet eller pausat. */
    oppna?: boolean;
    requestId: string;
  },
): Promise<{ spel: Spel; version: number; upprepad: boolean }> {
  const nyckel = kravNyckel(begaran.requestId);
  // Bevisen läses en gång, före den första frågan. Det som prövas är då säkert det som sparas.
  const [regler, scen] = [lasRegler(begaran.regelprov), lasScenprov(begaran.scenprov)];
  const val: Bolagsval = { backgroundId: lasVal(begaran.backgroundId), tableDesignId: lasVal(begaran.tableDesignId) };

  const bolag = await oppnaBolag(tx, aktor, begaran.operatorId, 'spel.publicera');
  const oppna = begaran.oppna === true;
  // Vyn Utvecklare får publicera i alla bolag, men läget i ett annat bolag är inte dess. Före spelet läses, så att svaret
  // är detsamma vilket läge spelet än har och också när det inte finns.
  if (oppna && aktor.slag === 'scout' && !bolag.hus) throw new PubliceringsFel('nekad');
  const spel = await kravSpel(tx, { operatorId: bolag.id, gameId: begaran.gameId });

  const tidigare = await hittaMedNyckel(tx, nyckel);
  if (tidigare) {
    const lika = regler !== null && scen !== null && tidigare.gameId === spel.id
      && kanoniskJson(tidigare.kolumner) === kanoniskJson(tillKolumner(regler, scen, val));
    if (!lika) throw new PubliceringsFel('nyckel_anvand');
    return { spel, version: tidigare.version, upprepad: true };
  }
  kravRevision(spel, begaran.expectedRevision);

  if (!regler || regler.spel !== spel.spel || !scen) throw new PubliceringsFel('ogiltigt');
  if (!scen.godkand || scen.rattighet === 'blocked') throw new PubliceringsFel('scen_ej_godkand');
  kravBordsform(scen, val);
  const nu = await lasNuvarande(tx, spel);
  const visas = await kravTillgang(tx, spel, scen, val, nu);

  // Samma scen och inget nytt val: bordet som bolaget har sparat följer med. Annars hade en ny gräns raderat det.
  const sparatBord = val.tableDesignId === null && nu?.sceneId === scen.sceneId ? nu.ownTableDesignId : null;
  const version = await skrivVersion(tx, aktor, spel, tillKolumner(regler, scen, val), sparatBord, nyckel);
  const pausadAv = spel.pausadAv === 'erasure' && visas !== nu?.visas ? await pausenUnder(tx, aktor, spel) : spel.pausadAv;
  const publicerat = await sparaSpel(tx, aktor, spel, { version, pausadAv }, {
    handling: 'game.published', requestId: nyckel,
    detalj: {
      version, sceneId: scen.sceneId, sceneVersion: scen.sceneVersion, ...val, sprak: regler.sprak, forval: regler.granser.forval,
      ...(pausadAv !== spel.pausadAv && { pausadAv: { fran: spel.pausadAv, till: pausadAv } }),
    },
  });
  // Ingen väg leder tillbaka till draft, så läget betyder att spelet aldrig har varit öppet eller pausat.
  const efter = oppna && spel.lage === 'draft' ? await sparaLage(tx, aktor, publicerat, 'live', null, nyckel) : publicerat;
  return { spel: efter, version, upprepad: false };
}

const STORSTA_SIDA = 100;

/**
 * Pausen som raderingen skrev över. Raden säger bara erasure, men journalen har kvar vem som pausade: den senaste raden om spelets
 * paus gäller. Bara den som får läsa bolagets journal kan få veta det, och det får inte vyn Utvecklare. Vet ingen säkert är pausen
 * Scouts, för bolaget häver den aldrig.
 */
async function pausenUnder(tx: Tx, aktor: Aktor, spel: Spel): Promise<'scout' | 'operator'> {
  if (aktor.slag === 'scout') return 'scout';
  for (let fore: number | null | undefined; fore !== null;) {
    const sida = await lasJournal(tx, aktor, { operatorId: spel.operatorId, urval: 'allt', antal: STORSTA_SIDA, ...(fore !== undefined && { fore }) });
    for (const { slag, id, handling, detalj } of sida.rader) {
      if (slag !== 'game' || id !== spel.id) continue;
      const { pausadAv } = detalj as { pausadAv?: { till: Spel['pausadAv'] } };
      if (pausadAv) return pausadAv.till === 'scout' ? 'scout' : 'operator';
      // Den första raden: ingen har pausat spelet före raderingen.
      if (handling === 'game.created') return 'operator';
    }
    fore = sida.nasta;
  }
  return 'scout';
}

// Bevisens form --------------------------------------------------------------------------------------------------
//
// Typerna lovar formen, men databasen fryser talen för alltid. Fel form ger null, och kopian har bara de kända fälten.

const FORVAL = /^[a-z][a-z0-9-]{0,39}$/;
const FLEST_MARKER = 12;

const mellan = (varde: unknown, minst: number, hogst: number): varde is number =>
  typeof varde === 'number' && Number.isSafeInteger(varde) && varde >= minst && varde <= hogst;
/** Hela kronor i ören. Halva insatsen och 3:2 blir då alltid hela ören. */
const belopp = (varde: unknown, minst: number): varde is number =>
  mellan(varde, minst, Number.MAX_SAFE_INTEGER) && varde % 100 === 0;

function lasRegler(prov: Partial<Regler> | null | undefined): Regler | null {
  const { spel, sprak, granser: ra, tider: tid } = prov ?? {};
  const [granser, tider] = [lasGranser(ra), lasTider(tid)];
  if (spel === undefined || (sprak !== 'en' && sprak !== 'sv') || !granser || !tider) return null;
  return { spel, sprak, granser, tider };
}

function lasGranser(ra: Partial<Granser> | null | undefined): Granser | null {
  const { forval, minMinor, maxMinor, sidoMaxMinor, pafyllningMinor, markerMinor } = ra ?? {};
  // I kopian är ett hål i listan undefined, och det syns i prövningen.
  const marker: readonly unknown[] = Array.isArray(markerMinor) ? [...markerMinor] : [];
  if (typeof forval !== 'string' || !FORVAL.test(forval)) return null;
  if (!belopp(minMinor, 100) || !belopp(maxMinor, minMinor) || !belopp(sidoMaxMinor, 100) || !belopp(pafyllningMinor, 0)) return null;
  if (marker.length < 1 || marker.length > FLEST_MARKER || !marker.every((en) => belopp(en, minMinor))) return null;
  return { forval, minMinor, maxMinor, sidoMaxMinor, pafyllningMinor, markerMinor: marker };
}

function lasTider(ra: Partial<Tider> | null | undefined): Tider | null {
  const { insatsMs, beslutMs, ledMs, kortMs } = ra ?? {};
  if (!mellan(insatsMs, 1, 600_000) || !mellan(beslutMs, 1, 600_000) || !mellan(ledMs, 0, 60_000) || !mellan(kortMs, 1, 60_000)) return null;
  return { insatsMs, beslutMs, ledMs, kortMs };
}

/** godkand är sant bara för exakt true. Om scenen får publiceras avgörs efter formen. foljScenen läser beviset på samma sätt. */
export function lasScenprov(prov: Partial<Scenprov> | null | undefined): Scenprov | null {
  const { sceneId: id, sceneVersion, godkand, rattighet, dealer, bordsform, valtBordsform } = prov ?? {};
  const sceneId = tolkaId(id);
  if (sceneId === null || !mellan(sceneVersion, 1, STORSTA_VERSION)) return null;
  if (rattighet !== 'cleared' && rattighet !== 'unclear' && rattighet !== 'blocked') return null;
  if (dealer !== 'docka' && dealer !== 'film' && dealer !== 'stillbild') return null;
  if (!arForm(bordsform) || (valtBordsform !== null && !arForm(valtBordsform))) return null;
  return { sceneId, sceneVersion, godkand: godkand === true, rattighet, dealer, bordsform, valtBordsform };
}
const arForm = (varde: unknown): varde is string => typeof varde === 'string' && varde !== '';

/** Bara null är scenens egen. Ett id med fel form blir tom text och svarar som ett id som inte finns. */
const lasVal = (id: string | null): string | null => (id === null ? null : (tolkaId(id) ?? ''));

// Scenen och valet -----------------------------------------------------------------------------------------------

/** Formerna kommer ur beviset. Filmen är inspelad vid scenens bord, så ett bord med en annan form går inte. */
function kravBordsform({ dealer, bordsform, valtBordsform }: Scenprov, { tableDesignId }: Bolagsval): void {
  const annanForm = valtBordsform !== null && valtBordsform !== bordsform;
  if ((tableDesignId === null) !== (valtBordsform === null) || (dealer === 'film' && annanForm)) throw new PubliceringsFel('ogiltigt');
}

/** Det en version visar: scenens dealer, och bakgrunden och bordet med bolagets val inräknade. */
type Innehall = { dealerId: string; backgroundId: string; tableDesignId: string };

/** Scenerna som bolaget får välja ur. En avvecklad scen räknas som en återkallad. */
const VALBAR = "t.revoked_at IS NULL AND c.status = 'active'";

/** Dockan eller filmdealern. En stillbild har ingen, och då står scenen själv för den. Tom bara när scenversionen saknas. */
const DEALER = 'coalesce(s.dealer_id, s.film_dealer_id, s.scene_id)';

/** Den som syns: dealern, eller stillbildens fil. En ny version av samma scen kan visa en annan. */
const VISAS = 'coalesce(s.dealer_id, s.film_dealer_id, s.still_asset_id, s.scene_id)';

/** Dealern är klar att väljas. En stillbild har ingen dealer och är alltid klar. */
const KLAR = `(coalesce(s.dealer_id, s.film_dealer_id) IS NULL OR EXISTS (
  SELECT FROM studio.dealers e WHERE e.id = coalesce(s.dealer_id, s.film_dealer_id) AND e.status = 'ready'))`;

type Nuvarande = Innehall & { sceneId: string; ownTableDesignId: string | null; visas: string };

/** Det spelets nuvarande version visar. null för ett spel utan version. */
async function lasNuvarande(tx: Tx, spel: Spel): Promise<Nuvarande | null> {
  const { rows } = await tx.query<Nuvarande>(
    `SELECT n.scene_id AS "sceneId", ${DEALER} AS "dealerId", ${VISAS} AS visas, coalesce(n.background_id, s.background_id) AS "backgroundId",
       coalesce(n.table_design_id, s.table_design_id) AS "tableDesignId", n.own_table_design_id AS "ownTableDesignId"
     FROM publish.game_versions n JOIN studio.scene_versions s ON s.scene_id = n.scene_id AND s.version = n.scene_version
     WHERE n.game_id = $1 AND n.version = $2`,
    [spel.id, spel.version],
  );
  return rows[0] ?? null;
}

/**
 * Dealern, bakgrunden och bordet, var för sig: de ska finnas i en scen som bolaget får välja nu, eller redan visas av
 * spelets nuvarande version. En återkallad scen stoppar alltså bara nya val, men också när valet är null eller en senare
 * version av samma scen. Dealern ska dessutom vara klar för att vara ett nytt val. Läses under bolagets lås. Ger id:t på den som syns.
 */
async function kravTillgang(tx: Tx, spel: Spel, scen: Scenprov, val: Bolagsval, nu: Nuvarande | null): Promise<string> {
  // Som text, för ett val med fel form är inget uuid.
  const { rows: [vald] } = await tx.query<{ valbar: boolean; slag: string; dealerId: string | null; visas: string } & Omit<Innehall, 'dealerId'>>(
    `SELECT ${VALBAR} AS valbar, s.dealer_kind AS slag, ${DEALER} AS "dealerId", ${VISAS} AS visas,
       coalesce($4, s.background_id::text) AS "backgroundId", coalesce($5, s.table_design_id::text) AS "tableDesignId"
     FROM publish.operator_scenes t JOIN studio.scenes c ON c.id = t.scene_id
     LEFT JOIN studio.scene_versions s ON s.scene_id = t.scene_id AND s.version = $3
     WHERE t.operator_id = $1 AND t.scene_id = $2`,
    [spel.operatorId, scen.sceneId, scen.sceneVersion, val.backgroundId, val.tableDesignId],
  );
  if (!vald || (!vald.valbar && nu?.sceneId !== scen.sceneId)) throw new PubliceringsFel('scen_ej_tilldelad');
  if (vald.dealerId === null) throw new PubliceringsFel('scen_ej_godkand');
  // Beviset säger ett annat slag än raden. Då är beviset fel, inte scenen, och kravBordsform har prövat fel slag.
  if (vald.slag !== scen.dealer) throw new PubliceringsFel('ogiltigt');

  // bool_or är tom när bolaget inte har någon scen kvar att välja ur.
  const { rows: [fritt] } = await tx.query<Record<'dealer' | 'bakgrund' | 'bord', boolean | null>>(
    `SELECT bool_or(${DEALER}::text = $2 AND ${KLAR}) AS dealer, bool_or(s.background_id::text = $3) AS bakgrund,
       bool_or(s.table_design_id::text = $4) AS bord
     FROM publish.operator_scenes t JOIN studio.scenes c ON c.id = t.scene_id JOIN studio.scene_versions s ON s.scene_id = t.scene_id
     WHERE t.operator_id = $1 AND ${VALBAR}`,
    [spel.operatorId, vald.dealerId, vald.backgroundId, vald.tableDesignId],
  );
  const dealernGar = fritt?.dealer || vald.dealerId === nu?.dealerId;
  const bakgrundenGar = fritt?.bakgrund || vald.backgroundId === nu?.backgroundId;
  const bordetGar = fritt?.bord || vald.tableDesignId === nu?.tableDesignId;
  if (!dealernGar || !bakgrundenGar || !bordetGar) throw new PubliceringsFel('scen_ej_tilldelad');
  return vald.visas;
}

// Versionen ------------------------------------------------------------------------------------------------------

/** Innehållet i en version, med databasens namn. Samma nyckel ska ge samma innehåll. Det sparade bordet räknas inte in: det
 *  kommer ur spelet, inte ur begäran. */
const tillKolumner = ({ sprak, granser, tider }: Regler, scen: Scenprov, val: Bolagsval) => ({
  scene_id: scen.sceneId, scene_version: scen.sceneVersion, background_id: val.backgroundId, table_design_id: val.tableDesignId,
  language: sprak, limit_preset: granser.forval, min_minor: granser.minMinor, max_minor: granser.maxMinor,
  side_max_minor: granser.sidoMaxMinor, refill_minor: granser.pafyllningMinor, chips_minor: granser.markerMinor,
  bet_ms: tider.insatsMs, action_ms: tider.beslutMs, lead_ms: tider.ledMs, card_ms: tider.kortMs,
});
type Kolumner = ReturnType<typeof tillKolumner>;

/** Söker i alla bolag. */
async function hittaMedNyckel(tx: Tx, nyckel: string): Promise<{ gameId: string; version: number; kolumner: Kolumner } | null> {
  const { rows } = await tx.query<Kolumner & { game_id: string; version: number }>(
    `SELECT game_id, version, scene_id, scene_version, background_id, table_design_id, language, limit_preset, min_minor, max_minor,
       side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms
     FROM publish.game_versions WHERE request_id = $1`,
    [nyckel],
  );
  if (!rows[0]) return null;
  const { game_id: gameId, version, ...kolumner } = rows[0];
  return { gameId, version, kolumner };
}

/** Raden är fast från och med nu. Ger numret. */
async function skrivVersion(
  tx: Tx, aktor: Aktor, spel: Spel, k: Kolumner, sparatBord: string | null, nyckel: string,
): Promise<number> {
  const { rows } = await tx.query<{ version: number }>(
    `INSERT INTO publish.game_versions (game_id, version, operator_id, request_id, published_by, scene_id, scene_version, background_id,
       table_design_id, language, limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor, bet_ms, action_ms,
       lead_ms, card_ms, own_table_design_id)
     VALUES ($1, (SELECT coalesce(max(v.version), 0) + 1 FROM publish.game_versions v WHERE v.game_id = $1), $2, $3, $4, $5, $6, $7, $8, $9,
       $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
     ON CONFLICT ON CONSTRAINT game_versions_request DO NOTHING RETURNING version`,
    [
      spel.id, spel.operatorId, nyckel, aktor.kontoId, k.scene_id, k.scene_version, k.background_id, k.table_design_id, k.language,
      k.limit_preset, k.min_minor, k.max_minor, k.side_max_minor, k.refill_minor, k.chips_minor, k.bet_ms, k.action_ms, k.lead_ms, k.card_ms,
      sparatBord,
    ],
  );
  // Ett annat bolag använde nyckeln i samma stund. I det egna bolaget stoppar låset det.
  if (!rows[0]) throw new PubliceringsFel('nyckel_anvand');
  return rows[0].version;
}
