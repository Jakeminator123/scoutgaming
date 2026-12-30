// Det publika lagret. En persons fil nekas innan leverantören anropas, annars är den publik i samma stund som registret säger nej.
import { FilFel } from './fel.ts';
import { lasFilsokvag } from './format.ts';
import { helgrans, kravNyckel, kravPost, kravSvar, rapportera, sha256Av, somFilFel, TIDSGRANS } from './leverantor.ts';
import type { Lagerval, PubliktLager } from './typer.ts';

export function skapaPubliktLager(val: Lagerval): PubliktLager {
  return {
    async spara(fil, innehall) {
      const delar = lasFilsokvag(fil.path);
      // Slaget prövas både i filen och i sökvägen, så att en felskriven fil inte tar sig förbi.
      if (fil.personId !== null || fil.slag === 'personer' || delar?.slag === 'personer') throw new FilFel('nekad');
      const post = kravPost(fil, 'public');
      if (delar?.slag !== fil.slag || delar.id !== fil.id) throw new FilFel('ogiltigt');
      if (innehall.byteLength !== post.bytes || sha256Av(innehall) !== post.sha256) throw new FilFel('inaktuell');
      const nyckel = kravNyckel(val);
      let taBort: (() => Promise<void>) | undefined;
      try {
        const klient = await val.klient();
        const svar = await klient.put(post.path, innehall, {
          access: 'public',
          nyckel,
          contentType: post.contentType,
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
  };
}
