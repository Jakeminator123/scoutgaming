// Spelen för Scout och för bolaget. Borttagna spel står inte med.
import { type Aktor, kravBehorighet, lasBolagen, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import { MAX_BOLAG, MAX_CHEFSBYTE } from '../tak.ts';
import type { Granser, Spel } from '../typer.ts';
import { oppnaBolag, SPELKALLA, SPELKOLUMNER } from './gemensamt.ts';
import { inomTaket } from './lobby.ts';
import { iNamnordning } from './namnordning.ts';
import { SPELBART } from './spelbart.ts';
import { GRANSER } from './uppslag.ts';

/** Alla bolag som inte är borttagna, också avstängda och bolag utan spel. För många bolag eller byte ger lagring. */
export async function lasChefensSpel(
  tx: Tx,
  aktor: Aktor,
): Promise<readonly { bolag: { id: string; slug: string; namn: string }; spel: readonly (Spel & { spelbart: boolean })[] }[]> {
  await kravBehorighet(tx, aktor, null, 'spel.lasa_alla');
  // Alla bolag går bara för Scout, så aktören är prövad här.
  const bolagen = await lasBolagen(tx, aktor as ScoutAktor);
  if (bolagen.length > MAX_BOLAG) throw new PubliceringsFel('lagring');
  const { rows } = await tx.query<Spel & { spelbart: boolean }>(
    `SELECT ${SPELKOLUMNER}, (${SPELBART}) AS spelbart ${SPELKALLA}
     JOIN identity.operators o ON o.id = g.operator_id
     WHERE g.status <> 'removed'`,
  );
  const perBolag = Map.groupBy(iNamnordning(rows, ({ id }) => id), ({ operatorId }) => operatorId);
  return inomTaket(bolagen.map(({ id, slug, namn }) => ({ bolag: { id, slug, namn }, spel: perBolag.get(id) ?? [] })), MAX_CHEFSBYTE);
}

type Publicerat = {
  sceneId: string;
  sceneVersion: number;
  backgroundId: string | null;
  tableDesignId: string | null;
  /** Bolagets eget bord när scenens används i stället. */
  ownTableDesignId: string | null;
  sprak: 'en' | 'sv';
  granser: Granser;
  vid: Date;
};

/** Bolagets egen lista, också pausade spel och utkast. */
export async function lasBolagetsSpel(
  tx: Tx,
  aktor: Aktor,
  operatorId: string,
): Promise<readonly (Spel & { publicerat: Publicerat | null })[]> {
  const bolag = await oppnaBolag(tx, aktor, operatorId, 'spel.lasa');
  // vid står för sig, eftersom en tid i JSON hade blivit text.
  const { rows } = await tx.query<Spel & { publicerat: Omit<Publicerat, 'vid'> | null; vid: Date }>(
    `SELECT ${SPELKOLUMNER}, v.published_at AS vid, CASE WHEN v.version IS NOT NULL THEN json_build_object(
         'sceneId', v.scene_id, 'sceneVersion', v.scene_version, 'backgroundId', v.background_id,
         'tableDesignId', v.table_design_id, 'ownTableDesignId', v.own_table_design_id, 'sprak', v.language,
         'granser', ${GRANSER}) END AS publicerat
     ${SPELKALLA}
     LEFT JOIN publish.game_versions v ON v.game_id = g.id AND v.version = g.current_version
     WHERE g.operator_id = $1 AND g.status <> 'removed'`,
    [bolag.id],
  );
  return iNamnordning(rows, ({ id }) => id).map(({ vid, publicerat, ...spel }) => ({ ...spel, publicerat: publicerat && { ...publicerat, vid } }));
}
