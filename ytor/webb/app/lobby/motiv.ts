// Det som rummet visar för varje rad i lobbyn.
import type { LobbySpel } from '@scout/grund-publicering/lobbyform';
import { dukningen } from '../../delar/dukning.ts';
import { bildadress } from '../../delar/lager.ts';
import type { Bolag } from './katalog.ts';
import type { Radmotiv } from './lobbyrum.tsx';

/** Ett spelbord visar scenens egen bild om den finns, annars bordet i rummet med sin filt. */
export const bordsmotiv = (spelen: readonly LobbySpel[]): Record<string, Radmotiv> =>
  Object.fromEntries(spelen.map(({ adress, stillbild }) => [adress, { ...dukningen(adress), bild: bildadress(stillbild) }]));

export const bolagsmotiv = (bolagen: readonly Bolag[]): Record<string, Radmotiv> =>
  Object.fromEntries(bolagen.map(({ slug }) => [slug, { ...dukningen(slug), bild: null }]));
