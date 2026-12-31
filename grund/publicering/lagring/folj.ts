// Spelen följer scenen: vilka spel som visar en scen nu, och en ny version av vart och ett när scenen får ett nytt nummer.
import { type Aktor, kravBehorighet } from '@scout/grund-bolag';
import { innehallshash, type Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import { MAX_CHEFSBYTE } from '../tak.ts';
import type { Bordsformer, Foljt, Scenprov, Spel, SpelMedScen } from '../typer.ts';
import { kravNyckel, oppnaAlla, sparaSpel, SPELKALLA, SPELKOLUMNER, tolkaId } from './gemensamt.ts';
import { inomTaket } from './lobby.ts';
import { iNamnordning, jamforNamn } from './namnordning.ts';
import { lasScenprov } from './publicera.ts';

/**
 * Spelen vars nuvarande version visar scenen, i alla bolag, också utkast, pausade och ett avstängt bolags. Aldrig
 * borttagna. En okänd scen ger saknas, och för många byte ger lagring.
 */
export async function lasSpelMedScen(tx: Tx, aktor: Aktor, sceneId: string): Promise<readonly SpelMedScen[]> {
  await kravBehorighet(tx, aktor, null, 'spel.lasa_alla');
  const id = tolkaId(sceneId);
  if (id === null || !(await lasScenen(tx, id, null))) throw new PubliceringsFel('saknas');
  return inomTaket(await spelMedScen(tx, id), MAX_CHEFSBYTE);
}

/**
 * En ny version av varje spel som visar scenen, med scennumret ur beviset och allt annat som det var. Läget och pausen
 * står kvar, och ett spel som redan har numret hoppas över. Tilldelningen och scenens status prövas aldrig: ett spel som
 * redan använder scenen följer med också när den är återkallad eller avvecklad.
 *
 * Anroparen har låst alla bolagen före det här anropet, eller inget lås alls. Saknas ett bolag blir svaret inaktuell.
 */
export async function foljScenen(
  tx: Tx,
  aktor: Aktor,
  begaran: { sceneId: string; scenprov: Scenprov; bordsformer: Bordsformer; requestId: string },
): Promise<{ foljda: readonly Foljt[]; upprepad: boolean }> {
  const requestId = kravNyckel(begaran.requestId);
  if (aktor.slag !== 'scout') throw new PubliceringsFel('nekad');
  // Bevisen läses en gång, före den första frågan. Det som prövas är då säkert det som sparas.
  const [sceneId, scen, former] = [tolkaId(begaran.sceneId), lasScenprov(begaran.scenprov), lasFormer(begaran.bordsformer)];

  // Utan lås, bara för att veta vilka bolag som ska låsas.
  const bolagen = sceneId === null ? [] : (await spelMedScen(tx, sceneId)).map(({ bolag }) => bolag.id);
  await oppnaAlla(tx, aktor, bolagen, 'spel.publicera');
  // Dealerlåset (etapp 5) hör hemma här: ensamt, efter bolagens lås och före scenversionen. Det tas av Lägg ut, som
  // skriver scenversionen före det här anropet, och aldrig av den här funktionen.
  const rad = sceneId === null ? null : await lasScenen(tx, sceneId, scen?.sceneVersion ?? null);
  if (sceneId === null || !rad) throw new PubliceringsFel('saknas');
  const spelen = await spelMedScen(tx, sceneId);
  // Bolaget valde scenen medan låsen togs, och dess eget lås är inte taget.
  if (spelen.some(({ bolag }) => !bolagen.includes(bolag.id))) throw new PubliceringsFel('inaktuell');

  const tidigare = await hittaFoljda(tx, sceneId, requestId);
  if (tidigare.length > 0) {
    if (tidigare.some((en) => en.sceneId !== sceneId || en.sceneVersion !== scen?.sceneVersion)) throw new PubliceringsFel('nyckel_anvand');
    return { foljda: tidigare.map(({ spel, version, bordBytt }) => ({ spel, version, bordBytt })), upprepad: true };
  }

  if (!scen || !former || scen.valtBordsform !== null || scen.sceneId !== sceneId) throw new PubliceringsFel('ogiltigt');
  if (!scen.godkand || scen.rattighet === 'blocked' || rad.slag === null) throw new PubliceringsFel('scen_ej_godkand');
  if (rad.slag !== scen.dealer) throw new PubliceringsFel('ogiltigt');

  // Allt prövas före den första skrivningen.
  if (spelen.some(({ sceneVersion }) => sceneVersion > scen.sceneVersion)) throw new PubliceringsFel('inaktuell');
  const nya = spelen.filter(({ sceneVersion }) => sceneVersion < scen.sceneVersion)
    .map((ett) => ({ spel: ett.spel, bord: valjBord(ett, scen, former) }));

  const foljda: Foljt[] = [];
  for (const { spel, bord } of nya) {
    const version = await skrivFoljd(tx, aktor, spel, { sceneVersion: scen.sceneVersion, bord, nyckel: spelnyckel(requestId, spel.id) });
    const efter = await sparaSpel(tx, aktor, spel, { version }, {
      handling: 'game.followed', detalj: { sceneId, sceneVersion: scen.sceneVersion, version }, requestId,
    });
    foljda.push({ spel: efter, version, bordBytt: bord.eget !== null });
  }
  return { foljda, upprepad: false };
}

// Läsningarna ----------------------------------------------------------------------------------------------------

/** null: scenen finns inte. slag är tomt när scenen saknar versionen. */
async function lasScenen(tx: Tx, sceneId: string, version: number | null): Promise<{ slag: Scenprov['dealer'] | null } | null> {
  const { rows } = await tx.query<{ slag: Scenprov['dealer'] | null }>(
    `SELECT s.dealer_kind AS slag FROM studio.scenes c
     LEFT JOIN studio.scene_versions s ON s.scene_id = c.id AND s.version = $2::integer WHERE c.id = $1`,
    [sceneId, version],
  );
  return rows[0] ?? null;
}

/** I bolagens namnordning och sedan spelens. Lika namn står i id:nas ordning, så att svaret är detsamma varje gång. */
export function iOrdning<T extends Spel>(rader: readonly T[], bolagsnamn: (rad: T) => string): T[] {
  return iNamnordning(rader, ({ id }) => id).sort((a, b) => jamforNamn(bolagsnamn(a), bolagsnamn(b))
    || (a.operatorId === b.operatorId ? 0 : a.operatorId < b.operatorId ? -1 : 1));
}

async function spelMedScen(tx: Tx, sceneId: string): Promise<SpelMedScen[]> {
  const { rows } = await tx.query<Spel & Omit<SpelMedScen, 'spel'>>(
    `SELECT ${SPELKOLUMNER}, json_build_object('id', o.id, 'slug', o.slug, 'namn', o.name) AS bolag,
       n.scene_version AS "sceneVersion", n.table_design_id AS "tableDesignId", n.own_table_design_id AS "ownTableDesignId"
     ${SPELKALLA}
     JOIN identity.operators o ON o.id = g.operator_id
     JOIN publish.game_versions n ON n.game_id = g.id AND n.version = g.current_version
     WHERE n.scene_id = $1 AND g.status <> 'removed'`,
    [sceneId],
  );
  return iOrdning(rows, ({ bolag }) => bolag.namn).map(({ bolag, sceneVersion, tableDesignId, ownTableDesignId, ...spel }) =>
    ({ bolag, spel, sceneVersion, tableDesignId, ownTableDesignId }));
}

// Nyckeln --------------------------------------------------------------------------------------------------------

/** Spelets egen nyckel, för varje version har en egen. Ett uuid ur hashen, så att samma begäran alltid ger samma. */
export function spelnyckel(requestId: string, gameId: string): string {
  return innehallshash({ requestId, gameId }).slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/**
 * Det som samma begäran har skrivit förut, med spelet som det är nu. Söker i alla spel som någon gång har haft scenen: ett
 * spel kan ha publicerats, bytt scen eller tagits bort sedan dess.
 */
async function hittaFoljda(tx: Tx, sceneId: string, requestId: string): Promise<(Foljt & { sceneId: string; sceneVersion: number })[]> {
  const { rows: haft } = await tx.query<{ id: string }>('SELECT DISTINCT n.game_id AS id FROM publish.game_versions n WHERE n.scene_id = $1', [sceneId]);
  const { rows } = await tx.query<Spel & { bolagsnamn: string; foljd: number; bordBytt: boolean; sceneId: string; sceneVersion: number }>(
    `SELECT ${SPELKOLUMNER}, o.name AS bolagsnamn, n.version AS foljd, n.own_table_design_id IS NOT NULL AS "bordBytt", n.scene_id AS "sceneId",
       n.scene_version AS "sceneVersion"
     ${SPELKALLA}
     JOIN identity.operators o ON o.id = g.operator_id
     JOIN publish.game_versions n ON n.game_id = g.id
     WHERE n.request_id = ANY($1::uuid[])`,
    [haft.map(({ id }) => spelnyckel(requestId, id))],
  );
  return iOrdning(rows, (rad) => rad.bolagsnamn).map(({ bolagsnamn: _namn, foljd, bordBytt, sceneId: scenen, sceneVersion, ...spel }) =>
    ({ spel, version: foljd, bordBytt, sceneId: scenen, sceneVersion }));
}

// Bordet ---------------------------------------------------------------------------------------------------------

/** Fel form ger null. Nycklarna är id:n i gemener. */
function lasFormer(ra: unknown): ReadonlyMap<string, string> | null {
  if (typeof ra !== 'object' || ra === null || Array.isArray(ra)) return null;
  const former = Object.entries(ra);
  return former.every(([id, form]) => tolkaId(id) === id && typeof form === 'string' && form !== '') ? new Map(former) : null;
}

/** visat är bolagets bord, och null är scenens. eget är bolagets bord när scenens används i stället. */
type Bord = { visat: string | null; eget: string | null };

/**
 * Filmen är inspelad vid scenens bord. Har bolagets bord en annan form används scenens, och valet sparas tills formen
 * passar igen. En docka och en stillbild går med alla bord.
 */
function valjBord({ tableDesignId, ownTableDesignId }: SpelMedScen, scen: Scenprov, former: ReadonlyMap<string, string>): Bord {
  const val = ownTableDesignId ?? tableDesignId;
  if (val === null || scen.dealer !== 'film') return { visat: val, eget: null };
  const form = former.get(val);
  // Bolaget bytte bord efter att anroparen läste formerna.
  if (form === undefined) throw new PubliceringsFel('inaktuell');
  return form === scen.bordsform ? { visat: val, eget: null } : { visat: null, eget: val };
}

// Versionen ------------------------------------------------------------------------------------------------------

/** En kopia av den nuvarande versionen med nytt scennummer och bord. Raden är fast från och med nu. Ger numret. */
async function skrivFoljd(tx: Tx, aktor: Aktor, spel: Spel, ny: { sceneVersion: number; bord: Bord; nyckel: string }): Promise<number> {
  const { rows } = await tx.query<{ version: number }>(
    `INSERT INTO publish.game_versions (game_id, version, operator_id, request_id, published_by, scene_id, scene_version, background_id,
       table_design_id, own_table_design_id, language, limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor, bet_ms,
       action_ms, lead_ms, card_ms)
     SELECT n.game_id, (SELECT max(v.version) + 1 FROM publish.game_versions v WHERE v.game_id = n.game_id), n.operator_id, $3::uuid,
       $4::uuid, n.scene_id, $5::integer, n.background_id, $6::uuid, $7::uuid, n.language, n.limit_preset, n.min_minor, n.max_minor,
       n.side_max_minor, n.refill_minor, n.chips_minor, n.bet_ms, n.action_ms, n.lead_ms, n.card_ms
     FROM publish.game_versions n WHERE n.game_id = $1 AND n.version = $2
     ON CONFLICT ON CONSTRAINT game_versions_request DO NOTHING RETURNING version`,
    [spel.id, spel.version, ny.nyckel, aktor.kontoId, ny.sceneVersion, ny.bord.visat, ny.bord.eget],
  );
  // Nyckeln står på en rad i ett spel som aldrig har haft scenen.
  if (!rows[0]) throw new PubliceringsFel('nyckel_anvand');
  return rows[0].version;
}
