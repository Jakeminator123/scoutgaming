// Det publika lagret. En persons fil nekas innan leverantören anropas, annars är den publik i samma stund som registret säger nej.
import { FilFel } from './fel.ts';
import { lasFilsokvag, type Slag } from './format.ts';
import {
  helgrans,
  kravBorttagning,
  kravNyckel,
  kravPost,
  kravSvar,
  rapportera,
  sha256Av,
  somFilFel,
  taBortHos,
  TIDSGRANS,
} from './leverantor.ts';
import type { Lagerval, PubliktLager } from './typer.ts';

/** Slagen som kan visa en person genom dealern. En kopia hos andra ska försvinna inom en timme efter en radering. */
const DEALERNS_SLAG: readonly Slag[] = ['dockor', 'rorelser', 'scener', 'filmklipp'];
const KORT_LIVSLANGD = 3600;

export function skapaPubliktLager(val: Lagerval): PubliktLager {
  return {
    async spara(fil, innehall, { dealerUtanPerson = false } = {}) {
      const delar = lasFilsokvag(fil.path);
      // Slaget prövas både i filen och i sökvägen, så att en felskriven fil inte tar sig förbi.
      if (fil.personId !== null || fil.slag === 'personer' || delar?.slag === 'personer') throw new FilFel('nekad');
      const post = kravPost(fil, 'public');
      if (delar?.slag !== fil.slag || delar.id !== fil.id) throw new FilFel('ogiltigt');
      if (innehall.byteLength !== post.bytes || sha256Av(innehall) !== post.sha256) throw new FilFel('inaktuell');
      const nyckel = kravNyckel(val);
      const kort = DEALERNS_SLAG.includes(fil.slag) && dealerUtanPerson !== true;
      let taBort: (() => Promise<void>) | undefined;
      try {
        const klient = await val.klient();
        const svar = await klient.put(post.path, innehall, {
          access: 'public',
          nyckel,
          contentType: post.contentType,
          ...(kort && { livslangdSek: KORT_LIVSLANGD }),
          abortSignal: helgrans(undefined).signal,
        });
        taBort = () => klient.del(post.path, { nyckel, abortSignal: AbortSignal.timeout(TIDSGRANS.metadata) });
        kravSvar(svar, post.path, 'public');
        return { url: svar.url };
      } catch (fel) {
        rapportera(val, fel);
        await taBort?.().catch(() => {});
        throw somFilFel(fel);
      }
    },

    async taBort(fil, avbryt) {
      // En persons fil ligger aldrig här, vad raden än säger.
      if (kravBorttagning(fil, 'public').slag === 'personer') throw new FilFel('nekad');
      await taBortHos(val, fil.path, kravNyckel(val), avbryt);
    },
  };
}
