import { cache } from 'react';
import { headers } from 'next/headers';
import { dealerStudioStates } from '../components/admin/admin-list-view.mjs';
import { validateProfile } from './dealers/dealer-forge-catalog.mjs';
import { createDealerForgeStore } from './dealers/dealer-forge-store.mjs';
import { profileHoldsSomething, profileSummary } from './dealers/dealer-remains.mjs';
import { STANDARD_OPERATOR_ROLES } from './operator-admin-api.mjs';
import { authorizedUiSession } from './ui-server';

// Serverdelen för Admins Next-sidor. Varje läsning går genom adminSession, som kör samma behörighet som gamla
// Admin (rollen admin eller superadmin; utloggad skickas till inloggningen). Layouten och sidan renderas var för
// sig, så en sida får aldrig lita på att layouten redan kontrollerat. cache() gäller bara den pågående begäran.
/** Det bolaget får ändra själv (partner-assignment.mjs adminAssignmentView). */
export type CompanyChoicesView = { allow: Record<string, boolean>; adjustable: Record<string, boolean>; limitPresets: string[]; languages: string[]; options: { limitPresets: string[]; languages: string[] };
  /** Admins uttryckliga listor, bara de som finns (dealers, backgrounds, tables). */
  lists?: { dealers?: string[]; backgrounds?: string[]; tables?: string[] };
  /** De gällande listorna, uttryckliga eller härledda ur scenerna, och varifrån (Får använda börjar där). */
  current?: { dealers: string[]; backgrounds: string[]; tables: string[] }; source?: Record<string, 'explicit' | 'derived'> };
export type AdminOperator = { id: string; slug: string; name: string; status: string; packageRevision: number | null; archivedAt: number | null; packageLanes?: string[];
  /** Dealerna i bolagets frysta scener (Får använda räknar de publicerade scenerna på dem, aldrig på projektets). */
  packageLaneDealers?: Record<string, string[]>; assignment?: CompanyChoicesView | null;
  archivedRooms?: { id: string; name: string; archivedAt: string | null }[] };
export type AdminRoom = { id: string; name: string; operatorId: string; game: string; state: string; compositionId: string; published: boolean; playable: boolean;
  dealers: { id: string; name: string }[]; playUrl: string | null; settingsMissing?: boolean; materialWarning?: string;
  /** Material det publicerade spelbordet visar och håller (lib/material-shown.mjs roomMaterialLists): Ta bort på kortet följer dem. */
  shownMaterials?: string[]; pausedMaterials?: string[] };
export type AdminDealer = { id: string; name: string; archived: boolean };
export type AdminComposition = { id: string; name: string; dealerIds?: string[] };
export type AdminCatalog = { administration: { revisions: { project: string; administration: string }; operators: AdminOperator[]; rooms: AdminRoom[]; dealers: AdminDealer[]; compositions: AdminComposition[] } };

export const adminPagePath = cache(async () => (await headers()).get('x-admin-page') || '/admin');

export const adminSession = cache(async () => {
  const list = await headers();
  return authorizedUiSession(new Request(`https://${list.get('host') || 'invalid'}/admin-app${await adminPagePath()}`, { headers: list }));
});

/** Bolag, spelbord, dealers och äldre scener: samma läsning som /admin/_data/catalog. */
export const readAdminCatalog = cache(async () => await (await adminSession()).native.readDesignCatalog() as AdminCatalog);

/** Det sparade projektet och administrationen (dealers, äldre scener, material, spelbordens inställningar). */
export const readAdminSaved = cache(async () => (await adminSession()).native.gamePolicy.readSaved());

/** Bolagets team, samma läsning som /admin-app/api/admin/workspace/company-team; null när bolaget inte finns. */
export const readAdminCompanyTeam = cache(async (operatorId: string) => {
  const { native } = await adminSession();
  if (typeof native.listOperatorDirectory !== 'function') throw Object.assign(new Error('studio_operator_directory_unavailable'), { statusCode: 503 });
  const [operator] = await native.listOperatorDirectory(operatorId);
  return operator ? { operator, standardRoles: STANDARD_OPERATOR_ROLES.map(role => ({ id: role.id, label: role.label, permissions: [...role.permissions] })) } : null;
});

/** Klippregistret, samma som /admin-app/api/videos. */
export const readAdminVideos = cache(async () => {
  const { native } = await adminSession();
  if (typeof native.videoRegistry !== 'function') throw Object.assign(new Error('studio_media_registry_unavailable'), { statusCode: 503 });
  return native.videoRegistry();
});

/** Dealernas uppmätta scener och material: samma poster som GET /api/forge/<dealer>/studio, men i en läsning och
 *  utan att läsa om projektet per dealer. Går lagret inte att läsa står alla dealers i `failed` och sidan visar det.
 *  `orphans` är rader som bär något för en dealer som inte finns i projektet (inte heller i den gamla papperskorgen):
 *  Material visar dem under Används inte, och Ta bort tömmer dem (lib/dealers/dealer-remains.mjs). */
export const readAdminDealerStudios = cache(async () => {
  const { native } = await adminSession();
  const project = (await readAdminSaved()).project as { dealers: { id: string; label: string }[]; dealerTrash?: { dealer?: { id: string } }[] };
  const dealers = project.dealers, known = new Set([...dealers.map(row => row.id), ...(project.dealerTrash ?? []).flatMap(entry => entry.dealer ? [entry.dealer.id] : [])]);
  try {
    const store = createDealerForgeStore({ repository: native.repository, scope: native.config.scope });
    const profiles = await store.listProfiles() as { dealerId: string; profile: Record<string, unknown>; revision?: number }[];
    const orphans = profiles.filter(row => !known.has(row.dealerId) && profileHoldsSomething(row.profile)).map(row => ({ dealerId: row.dealerId, ...profileSummary(row) }))
      .sort((a, b) => a.dealerId.localeCompare(b.dealerId));
    return { ...dealerStudioStates(dealers, profiles, validateProfile), orphans };
  } catch (error) {
    console.warn('admin_dealer_studios_unavailable', { code: (error as { code?: string })?.code });
    return { states: [], failed: dealers.map(({ id, label }) => ({ id, label })), orphans: [] };
  }
});
