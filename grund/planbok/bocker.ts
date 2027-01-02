// Dörren @scout/grund-planbok/bocker: stämmer bokföringen? Bara prov och drift, och bara läsning.
import type { Las } from '@scout/grund-databas';
import type { Oren } from './typer.ts';

export type Bokforingsfel = {
  slag: 'saldo' | 'lopande_saldo' | 'avrakning' | 'utbetalning_utan_avrakning' | 'insats_utan_avrakning';
  spelarId: string;
  rundaId: string | null;
  vantat: Oren;
  fanns: Oren;
};

// Allt läses i en enda sats, och därmed ur en enda bild av databasen. En runda som avräknas under tiden syns helt eller
// inte alls. Dragningarna känns igen på tecknet, så ett nytt slag räknas med av sig självt.
//
// En runda som pågår får ha dragna insatser utan avräkning. Ett bord har en runda i taget och avräknar alla spelare på en
// gång. En runda är därför över när bordet har dragit en insats i en senare runda, eller när någon i den är avräknad.
// Efter ett dygn räknas den också som över. Frågan om bordets senaste insats ser alla spelare, också när en enda prövas.
// Den ställs bara för rundorna i oavraknad och läser en enda rad: den sista vid bordet i indexet ledger_table_debits,
// ur databasfil 075. Med en spelare läses därför bara den spelarens rader och en rad till per runda utan avräkning.
//
// Bordet står som ett intervall och först i ordningen, med flit. Då är det indexet det enda som ger ordningen. Med en
// likhet och bara id i ordningen väljer planeraren gärna att gå bakifrån genom hela ledgern tills en rad vid bordet
// dyker upp, och läser då alla nyare rader när bordet har stått stilla. Spelarens egen insats är en dragning vid
// bordet, så den senaste är aldrig äldre än den.
const FRAGA = `
  WITH bok AS (
    SELECT l.id, l.player_id, l.round_id, l.kind, l.amount_minor, l.balance_after_minor,
      sum(l.amount_minor) OVER (PARTITION BY l.player_id ORDER BY l.id) AS lopande
    FROM play.ledger l
    WHERE $1::uuid IS NULL OR l.player_id = $1::uuid
  ), summa AS (
    SELECT player_id, sum(amount_minor) AS belopp FROM bok GROUP BY player_id
  ), runda AS (
    SELECT player_id, round_id,
      coalesce(-sum(amount_minor) FILTER (WHERE amount_minor < 0), 0) AS insats,
      coalesce(sum(amount_minor) FILTER (WHERE kind = 'payout'), 0) AS ater,
      max(id) FILTER (WHERE amount_minor < 0) AS sista_insats
    FROM bok GROUP BY player_id, round_id
  ), forsta_avvikelsen AS (
    SELECT DISTINCT ON (player_id) player_id, round_id, lopande, balance_after_minor
    FROM bok WHERE balance_after_minor <> lopande ORDER BY player_id, id
  ), oavraknad AS MATERIALIZED (
    SELECT r.* FROM runda r
    WHERE NOT EXISTS (SELECT FROM play.settlements a WHERE a.player_id = r.player_id AND a.round_id = r.round_id)
  ), fel (ordning, slag, player_id, round_id, vantat, fanns) AS (
    SELECT 1, 'saldo', p.id, NULL::uuid, coalesce(s.belopp, 0), p.balance_minor
    FROM play.players p LEFT JOIN summa s ON s.player_id = p.id
    WHERE ($1::uuid IS NULL OR p.id = $1::uuid) AND p.balance_minor <> coalesce(s.belopp, 0)
    UNION ALL
    SELECT 2, 'lopande_saldo', player_id, round_id, lopande, balance_after_minor FROM forsta_avvikelsen
    UNION ALL
    SELECT v.ordning, 'avrakning', a.player_id, a.round_id, v.vantat, v.fanns
    FROM play.settlements a
    LEFT JOIN runda r ON r.player_id = a.player_id AND r.round_id = a.round_id
    CROSS JOIN LATERAL (VALUES
      (3, coalesce(r.insats, 0), a.staked_minor),
      (4, coalesce(r.ater, 0), a.returned_minor)
    ) v (ordning, vantat, fanns)
    WHERE ($1::uuid IS NULL OR a.player_id = $1::uuid) AND v.vantat <> v.fanns
    UNION ALL
    SELECT 5, 'utbetalning_utan_avrakning', player_id, round_id, 0, ater FROM oavraknad WHERE ater > 0
    UNION ALL
    SELECT 6, 'insats_utan_avrakning', o.player_id, o.round_id, 0, o.insats
    FROM oavraknad o
    WHERE o.insats > 0 AND o.ater = 0 AND NOT EXISTS (
      SELECT FROM play.ledger egen
      CROSS JOIN LATERAL (
        SELECT l.round_id, l.at FROM play.ledger l
        WHERE l.table_id BETWEEN egen.table_id AND egen.table_id AND l.amount_minor < 0
        ORDER BY l.table_id DESC, l.id DESC LIMIT 1
      ) senaste
      WHERE egen.id = o.sista_insats AND senaste.round_id = o.round_id AND senaste.at > now() - interval '1 day'
        AND NOT EXISTS (SELECT FROM play.settlements a WHERE a.round_id = o.round_id)
    )
  )
  SELECT slag, player_id AS "spelarId", round_id AS "rundaId", vantat::bigint AS vantat, fanns::bigint AS fanns
  FROM fel ORDER BY player_id, ordning, round_id`;

/**
 * En tom lista betyder att allt stämmer. Utan spelarId prövas alla spelare. Rollen måste få läsa players, ledger och
 * settlements. avrakning ger en rad per belopp som avviker, insatsen först. En utbetalning eller en dragning utan runda
 * räknas som en utan avräkning. Saknar rundan avräkning och har en utbetalning ges bara utbetalning_utan_avrakning.
 *
 * Rundans läge ägs av grund/spelbord och läses inte här. En oavräknad insats i bordets senaste runda syns därför när
 * någon annan i rundan är avräknad, när nästa runda drar sin första insats eller efter ett dygn, det som kommer först.
 */
export async function kontrolleraBocker(las: Las, i: { spelarId?: string } = {}): Promise<Bokforingsfel[]> {
  return (await las.query<Bokforingsfel>(FRAGA, [i.spelarId ?? null])).rows;
}

/**
 * Spelaren med närmast större id än efter, null börjar från början. Svaret är null när det inte finns någon fler. Driften
 * går så genom alla, med en transaktion per spelare: då växer varje sats bara med en spelares rundor, aldrig med hela
 * bokföringen. Ingen prövning jämför två spelare, så det gör inget att de läses vid olika tidpunkter.
 */
export async function kontrolleraNastaSpelare(
  las: Las,
  efter: string | null,
): Promise<{ spelarId: string; fel: Bokforingsfel[] } | null> {
  const { rows: [nasta] } = await las.query<{ id: string }>(
    'SELECT id FROM play.players WHERE $1::uuid IS NULL OR id > $1::uuid ORDER BY id LIMIT 1',
    [efter],
  );
  return nasta ? { spelarId: nasta.id, fel: await kontrolleraBocker(las, { spelarId: nasta.id }) } : null;
}
