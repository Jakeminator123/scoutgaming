// Kontraktet mellan rutterna för tagningar och webbläsaren. Bara typer. Ett svar bär aldrig ett namn på en person eller dealer.
import type { Klippnamn } from '@scout/innehall-filmklipp/lagring';

/** Kroppen till POST /studio/api/tagningar: en film som redan är uppladdad. Exakt de här fälten. */
export type Tagningsfraga = {
  /** Id:t på en filmdealer i bruk. */
  dealer: string;
  /** Id:t som uppladdningen gav. */
  fil: string;
  /** Om det syns kort i filmen. */
  kort: boolean;
  /** Om filmen är gjord med AI. Räknas bara för en dealer utan en verklig person. */
  genererad: boolean;
  /** Det som dealern gör, i ordning: id ur `valbaraFilmer`. Tom när ägaren inte har valt något. */
  foljd: readonly string[];
};

/**
 * `jobb` när filmen är köad, och `tagning` när den redan är läst. Samma fråga igen ger samma svar. Står filmen i kö med andra svar
 * blir det 409 `pagar_redan`. En film eller dealer som inte finns, inte hör ihop eller är av fel slag ger alltid 404 `saknas`.
 */
export type Tagningssvar = { jobb: string } | { tagning: string };

/**
 * Kroppen till PUT /studio/api/tagningar/[id]/snitt: strecken som de står på skärmen, eller det som dealern gör när tagningen saknar
 * snitt. `sedd` är versionen på skärmen, 0 när snitt saknas.
 */
export type Snittfraga = { dealer: string; sedd: number; strecken: readonly number[] } | { dealer: string; sedd: 0; foljd: readonly string[] };

/**
 * Versionen som frågan blev: `sedd` + 1. Samma fråga igen ger samma svar. Hann någon annan före blir det 409 `inaktuell`. Ryms följden
 * inte i filmen blir det 422 `ogiltig_data`, och en trasig fråga eller streck som inte ryms ger 422 `ogiltigt`. En okänd eller borttagen
 * tagning och en annan dealers ger samma 404 `saknas`.
 */
export type Snittsvar = { version: number };

/** Kroppen till POST /studio/api/tagningar/[id]/klipp. `sedd` är snittets version på skärmen. */
export type Klippfraga = { dealer: string; sedd: number };

/**
 * `jobb` när klippen görs, och `klart` när de redan är gjorda ur den versionen och inget led väntar på sitt spår. Samma fråga igen
 * ger samma svar. Är `sedd` inte den senaste versionen blir det 409 `inaktuell`, och 409 `pagar_redan` när klippen görs ur en äldre
 * just nu. Går tagningen inte att göra klipp av blir det 422 `ogiltig_data`. En okänd eller borttagen tagning och en annan dealers
 * ger samma 404 `saknas`.
 */
export type Klippsvar = { jobb: string } | { klart: true };

/** Kroppen till POST /studio/api/tagningar/[id]/radera. */
export type Raderingsfraga = { dealer: string };

/** Tagningen är borta. Samma fråga igen ger samma svar. */
export type Tagningsradering = { borttagen: true };

/** 409 när klipp visar tagningen. Inget är borttaget. Varje annat nej bär bara `kod` och `begaran`. */
export type Anvandssvar = { kod: 'anvands'; klipp: readonly Klippnamn[]; begaran: string };
