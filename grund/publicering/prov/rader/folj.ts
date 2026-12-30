// Behörighetsraderna för spelen som följer scenen, begäran som proven ändrar en sak i åt gången, och spel på en scen.
import { randomUUID } from 'node:crypto';
import { ID } from '@scout/prov-fixtur';
import { foljScenen, lasSpelMedScen } from '../../lagring/folj.ts';
import { type Behorighetsrad, scenprov, type Varld } from '../hjalp.ts';

export type Foljande = Parameters<typeof foljScenen>[2];

const { scen1 } = ID.scener;

/** Fixturens första scen till sin andra version, med en egen nyckel. Bara bolag A:s pausade spel står på den första. */
export const foljande = (andrat: Partial<Foljande> = {}): Foljande => ({
  sceneId: scen1, scenprov: scenprov({ sceneId: andrat.sceneId ?? scen1, sceneVersion: 2 }), bordsformer: {}, requestId: randomUUID(), ...andrat,
});

/** Ett nytt spel i bolaget, inlagt som admin: skapaSpel nekar ett avstängt bolag. */
export async function nyttSpel(v: Varld, operatorId: string, namn: string): Promise<string> {
  const { rows } = await v.admin.query<{ id: string }>(
    `WITH nytt AS (INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id)
       VALUES ($1, 'blackjack', $2, 'SEK', gen_random_uuid()) RETURNING id, operator_id)
     INSERT INTO publish.game_addresses (operator_id, address, game_id, state)
     SELECT operator_id, 'bord-' || left(id::text, 8), id, 'current' FROM nytt RETURNING game_id AS id`, [operatorId, namn]);
  return rows[0]!.id;
}

/** En ny version av spelet på scenen, inlagd som admin. Resten är som i det öppna spelets andra version, som har andra gränser. */
export async function laggPaScen(
  v: Varld, gameId: string, sceneId: string,
  val: { sceneVersion?: number; backgroundId?: string | null; tableDesignId?: string | null } = {},
): Promise<void> {
  const andrat = {
    scene_id: sceneId, scene_version: val.sceneVersion ?? 1, background_id: val.backgroundId ?? null, table_design_id: val.tableDesignId ?? null,
    own_table_design_id: null, language: 'en', bet_ms: 21_000, action_ms: 16_000, lead_ms: 1_700, card_ms: 1_300, request_id: randomUUID(),
    published_at: '2026-01-02T03:04:05Z',
  };
  await v.admin.query(
    `WITH ny AS (
       INSERT INTO publish.game_versions
       SELECT (jsonb_populate_record(n, $2::jsonb || jsonb_build_object('game_id', g.id, 'operator_id', g.operator_id,
         'version', coalesce(g.current_version, 0) + 1))).*
       FROM publish.games g, publish.game_versions n WHERE g.id = $1 AND n.game_id = $3 AND n.version = 2 RETURNING game_id, version
     )
     UPDATE publish.games g SET current_version = ny.version FROM ny WHERE g.id = ny.game_id`,
    [gameId, JSON.stringify(andrat), ID.spel.oppet],
  );
}

export const RADER: readonly Behorighetsrad[] = [
  {
    // Gäller alla bolag, så den som hör till ett bolag får nej och inte saknas. Scenen finns bara i bolag A.
    namn: 'lasSpelMedScen', handling: null, medSpel: false,
    svar: { aAdmin: 'nekad', aLasare: 'nekad', bAdmin: 'nekad', chef: 'ja', utvecklare: 'ja', spelare: 'nekad' },
    gor: (tx, aktor) => lasSpelMedScen(tx, aktor, scen1),
  },
  {
    namn: 'foljScenen', handling: 'game.followed', medSpel: false,
    svar: { aAdmin: 'nekad', aLasare: 'nekad', bAdmin: 'nekad', chef: 'nekad', utvecklare: 'ja', spelare: 'nekad' },
    gor: (tx, aktor) => foljScenen(tx, aktor, foljande()),
  },
];
