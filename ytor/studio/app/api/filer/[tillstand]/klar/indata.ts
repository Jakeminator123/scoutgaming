// Kroppen till slutanropet: tom, eller ett bevis med textens version. Ett nej säger aldrig vad som stod i den.
import { arPost } from '@scout/innehall-bord/kontroll';
import type { Klarfraga } from '../../../../../filrutter.ts';
import { lasSamtycke } from '../../../personer/indata.ts';

export function lasKlarfraga(ra: unknown): Klarfraga | null {
  if (!arPost(ra)) return null;
  const falten = Object.keys(ra).join();
  if (falten === '') return {};
  const bevis = falten === 'bevis' ? lasSamtycke(ra.bevis) : null;
  return bevis === null ? null : { bevis };
}
