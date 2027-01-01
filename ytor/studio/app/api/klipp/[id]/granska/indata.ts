// Kroppen till granskningen av ett filmklipp: exakt fälten i klippvalsrutter.ts. Ett nej säger aldrig vad som stod i dem, och ett konto
// i kroppen är ett okänt fält.
import { KontoFel } from '@scout/grund-konton';
import { arPost } from '@scout/innehall-bord/kontroll';
import type { Granskningsbegaran } from '../../../../../klippvalsrutter.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const nagotAv = <T extends string>(ord: Readonly<Record<T, true>>) => (v: unknown): v is T => typeof v === 'string' && Object.hasOwn(ord, v);
const arGranskning = nagotAv<Granskningsbegaran['sag']>({ ny: true, godkand: true, underkand: true });
const arSvar = nagotAv<Granskningsbegaran['svar']>({ godkand: true, underkand: true });

/** Allt annat än de tre fälten är felformat. */
export function lasGranskning(ra: unknown): Granskningsbegaran {
  if (arPost(ra) && Object.keys(ra).sort().join() === 'dealerId,sag,svar') {
    const { dealerId, sag, svar } = ra;
    if (arId(dealerId) && arGranskning(sag) && arSvar(svar)) return { dealerId, sag, svar };
  }
  throw new KontoFel('felformad');
}

/** Klippets id ur vägen. Fel form får samma svar som ett okänt klipp. */
export function kravKlippId({ id = '' }: Readonly<Record<string, string>>): string {
  if (!arId(id)) throw new KontoFel('saknas');
  return id;
}
