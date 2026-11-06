import { cache } from 'react';
import { headers } from 'next/headers';
import { authorizedUiSession } from './ui-server';

// Serverdelen för Admins Next-sidor. Varje läsning går genom adminSession, som kör samma behörighet som gamla
// Admin (rollen admin eller superadmin; utloggad skickas till inloggningen). Layouten och sidan renderas var för
// sig, så en sida får aldrig lita på att layouten redan kontrollerat. cache() gäller bara den pågående begäran.
export type AdminOperator = { id: string; slug: string; name: string; status: string; packageRevision: number | null; archivedAt: number | null };
export type AdminRoom = { id: string; name: string; operatorId: string; game: string; state: string; compositionId: string; published: boolean; playable: boolean;
  dealers: { id: string; name: string }[]; playUrl: string | null; settingsMissing?: boolean; materialWarning?: string };
export type AdminDealer = { id: string; name: string; archived: boolean };
export type AdminComposition = { id: string; name: string };
export type AdminCatalog = { administration: { revisions: { project: string; administration: string }; operators: AdminOperator[]; rooms: AdminRoom[]; dealers: AdminDealer[]; compositions: AdminComposition[] } };

export const adminPagePath = cache(async () => (await headers()).get('x-admin-page') || '/admin/ny');

export const adminSession = cache(async () => {
  const list = await headers();
  return authorizedUiSession(new Request(`https://${list.get('host') || 'invalid'}/studio${await adminPagePath()}`, { headers: list }));
});

/** Bolag, spelbord, dealers och äldre scener: samma läsning som /admin/_data/catalog. */
export const readAdminCatalog = cache(async () => await (await adminSession()).native.readDesignCatalog() as AdminCatalog);

/** Det sparade projektet och administrationen (dealers, äldre scener, material, spelbordens inställningar). */
export const readAdminSaved = cache(async () => (await adminSession()).native.gamePolicy.readSaved());

/** Klippregistret, samma som /studio/api/videos. */
export const readAdminVideos = cache(async () => {
  const { native } = await adminSession();
  if (typeof native.videoRegistry !== 'function') throw Object.assign(new Error('studio_media_registry_unavailable'), { statusCode: 503 });
  return native.videoRegistry();
});
