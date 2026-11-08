// Använd i scen på ett materialkort (Jakob 8 nov 2026): en bakgrund eller ett bord sätts i en vald scen på samma sätt som på
// scenens sida (scene-edit.mjs withBackground och withTable) och sparas. Inget publiceras: spelborden får ändringen när bolaget
// publicerar dem. Här finns valen och sparningen; dialogen är material-scene-dialog.tsx.
import { displayName } from './admin-list-view.mjs';
import { standardBackgrounds } from './dealer-table-flow.mjs';
import { sceneChanged, sceneHref, sceneTables, sceneTablesInUse, withBackground, withScene, withTable } from './scene-edit.mjs';

const chosen = layer => layer?.default ?? layer?.allowed?.[0] ?? null;

/**
 * Scenerna materialet kan sättas i, räknade på sidan: varje scen med sin bakgrund och sitt bord nu, borden som är uppmätta för
 * scenens dealers filmbank (sceneTables utan scenens egna) och bolagen där dess spelbord publiceras. `backgrounds` är
 * bakgrunderna en scen kan få (minst 1920 × 1080, samma som scenens väljare).
 */
export function sceneUseChoices({ project, manifests = [], administration = null }) {
  const scenes = (project.lanes ?? []).map(lane => {
    const tables = sceneTables(project, lane, manifests).filter(row => !row.own).map(row => row.id);
    const companies = [...new Map(sceneTablesInUse({ administration }, lane.id).filter(room => room.company).map(room => [room.href, { name: room.company, href: room.href }])).values()];
    return { id: lane.id, name: displayName(lane.label, lane.id), href: sceneHref(lane.id), background: chosen(lane.layers.background), table: chosen(lane.layers.table), tables, companies };
  }).sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  return { scenes, backgrounds: standardBackgrounds(project).map(row => row.id) };
}

/** Scenerna att välja för ett material, med de som redan har det markerade (`current`). Tomt när materialet inte kan sättas i någon. */
export function sceneUseTargets(choices, material) {
  if (material.role === 'background') {
    if (!choices.backgrounds.includes(material.id)) return [];
    return choices.scenes.map(scene => ({ ...scene, current: scene.background === material.id }));
  }
  if (material.role === 'table') return choices.scenes.filter(scene => scene.tables.includes(material.id)).map(scene => ({ ...scene, current: scene.table === material.id }));
  return [];
}

/**
 * Sätter materialet i scenen och sparar: läser det senast sparade projektet (client.load), byter bakgrund eller bord som scenens
 * sida gör och sparar med projektets vanliga sparning (client.save). Ett bord får sin uppmätta plats för scenens dealer
 * (readPlacement: scene-editor.tsx readTableChoice); utan den sparas inget. Ger { changed }: false när scenen redan hade materialet.
 */
export async function putMaterialInScene({ client, readPlacement, sceneId, material }) {
  const { project } = await client.load();
  const lane = (project.lanes ?? []).find(row => row.id === sceneId);
  if (!lane) throw Error('Scenen finns inte längre. Läs in sidan igen.');
  let next;
  if (material.role === 'background') next = withBackground(lane, lane, material.id);
  else if (material.role === 'table') {
    const placement = await readPlacement(chosen(lane.layers.dealer) ?? '', sceneId, material.id);
    next = placement?.status === 'ready' ? withTable(project, lane, material.id, placement) : null;
    if (!next) throw Error('Bordet är inte uppmätt för scenens dealer och kan inte sättas här. Inget sparades.');
  } else throw Error('Bara bakgrunder och bord kan sättas i en scen.');
  if (!sceneChanged(lane, next)) return { changed: false };
  await client.save(withScene(project, next));
  return { changed: true };
}
