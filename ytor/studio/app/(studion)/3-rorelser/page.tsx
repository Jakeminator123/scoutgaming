import type { Tx } from '@scout/grund-databas';
import { lasDockor } from '@scout/innehall-dockor/lagring';
import { Lankknapp, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler, lasSparen } from '../../../filer.ts';
import type { Kartdealer, Kartdocka } from '../../../klippvalsrutter.ts';
import { skyddadSida } from '../../../sida.ts';
import { studioadress } from '../../../steg.ts';
import { bestall } from '../../../texter/bestall.ts';
import { graStudio } from '../../../texter/gra-studio.ts';
import { kartan as ord } from '../../../texter/kartan.ts';
import { studio } from '../../../texter/studio.ts';
import { tagning } from '../../../texter/tagning.ts';
import { byggUtbud } from '../../../utbud.ts';
import type { Spelunderlag } from './dockscen.ts';
import { Kartan } from './kartan.tsx';
import { type Egendocka, kartanFor, lasDealerkarta, lasKartdealrar, type Serverkarta } from './underlag.ts';

const text = studio.steg['3-rorelser'];

export const metadata: Metadata = { title: text.namn };

const filadress = (id: string): string => studioadress(`/api/fil/${id}`);

/**
 * Förvalen ur steg 4: det första bordet, den första skon och slasken. Null när bordet eller dockan saknar adress. En egen docka
 * spelas ur sina egna filer, och går inte att spela förrän hennes vila är färdig.
 */
function spelunderlag(egen?: Egendocka): Spelunderlag | null {
  const { bord: bordsfil, docka: scouts } = lasFiler();
  const { bord: [bord], skor: [sko], slaskar: [slask] } = byggUtbud(null);
  if (!(bordsfil && bord && sko && slask)) return null;
  if (!egen) return scouts ? { bordsfil, dockfiler: scouts, bord, sko, slask } : null;
  return egen.telefon && egen.vila ? { bordsfil, dockfiler: filadress(''), docka: filadress(egen.telefon), vila: egen.vila, bord, sko, slask } : null;
}

type Underlag = { dealrar: readonly Kartdealer[]; scouts: string | null; karta: Serverkarta | null; okand: boolean };

/**
 * Scouts docka är förvald. Är hon inte inlagd, och ingen annan är vald, visas standardlistan utan något att välja. De egna dockorna
 * läses för sig: `lasKartdealrar` är också steg 4:s, och en egen docka går inte att lägga ut än. Utan lista har de ingen karta.
 */
async function lasUnderlaget(tx: Tx, sok: URLSearchParams): Promise<Underlag> {
  const kartans = await lasKartdealrar(tx);
  const scouts = kartans.find(({ slag }) => slag === 'docka')?.id ?? null;
  const egna = scouts === null ? [] : (await lasDockor(tx)).filter(({ id }) => id !== scouts);
  const dealrar = [
    ...kartans.filter(({ slag }) => slag === 'docka'), ...egna.map(({ id, namn }) => ({ id, namn, slag: 'docka' as const })), ...kartans.filter(({ slag }) => slag === 'film'),
  ];
  const onskad = sok.get('dealer');
  const hittad = dealrar.find(({ id }) => id === onskad);
  const vald = hittad ?? dealrar.find(({ slag }) => slag === 'docka') ?? null;
  return { dealrar, scouts, karta: vald && await lasDealerkarta(tx, vald, egna.find(({ id }) => id === vald.id)), okand: onskad !== null && !hittad };
}

/** Dealern som en docka att beställa klipp för. Null för en filmdealer och utan dealer. */
function dockan(karta: Serverkarta | null): (Kartdocka & { namn: string }) | null {
  if (karta?.dealer.slag !== 'docka') return null;
  const { dealer: { namn }, egen } = karta;
  // Rutan säger «Scouts docka», som väljaren gör bredvid en egen docka.
  return egen ? { slag: 'egen', namn, harDocka: egen.harDocka, fardiga: egen.fardiga } : { slag: 'standard', namn: bestall.scoutsDocka };
}

export default skyddadSida<Underlag>('/3-rorelser', ({ aktor, data: { dealrar, scouts, karta, okand } }) => {
  const egen = karta?.egen;
  // Varför en egen docka inte går att spela än, med vägen dit det går att göra något åt.
  const saknar = egen && !egen.harDocka ? bestall.utanDocka : egen && egen.fardiga === 0 ? bestall.utanRorelser : null;
  return (
    <Skal aktor={aktor} aktuellt={3}>
      <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
        <div className="flex min-w-0 flex-col items-start gap-6">
          <Lankknapp href={studioadress('/3-rorelser/tagning')}>{tagning.rubrik}</Lankknapp>
          <Dealrarna dealrar={dealrar} scouts={scouts} vald={karta?.dealer.id ?? null} />
          {okand ? <p className="text-md text-pretty text-varning">{ord.okandDealer}</p> : null}
          {saknar && karta ? (
            <div data-docka-saknar className="flex min-w-0 flex-col items-start gap-2">
              <p className="text-md text-pretty text-varning">{saknar}</p>
              <Lankknapp href={studioadress(`/2-docka?${new URLSearchParams({ dealer: karta.dealer.id })}`)}>{bestall.tillSteg2}</Lankknapp>
            </div>
          ) : null}
        </div>
        <Kartan
          {...kartanFor(karta)} spelas={spelunderlag(egen)} medSpar={egen ? [] : lasSparen()} dealerId={karta?.dealer.id ?? null} docka={dockan(karta)}
        />
        <p className="text-base text-svag">{text.byggs}</p>
        <Stegnav id="3-rorelser" />
      </Sida>
    </Skal>
  );
}, (tx, _aktor, sok) => lasUnderlaget(tx, sok));

/** Dealern väljs med en länk, så att en skickad adress visar samma karta. Finns bara Scouts docka är det inget att välja. */
function Dealrarna({ dealrar, scouts, vald }: { dealrar: readonly Kartdealer[]; scouts: string | null; vald: string | null }) {
  if (dealrar.filter(({ id }) => id !== scouts).length === 0) return null;
  // Scouts docka har ingen fråga i adressen: hon är förvald, också innan hon är inlagd.
  const andra = dealrar.filter(({ id }) => id !== scouts).map(({ id, namn }) => ({ id: id as string | null, namn, fraga: `?${new URLSearchParams({ dealer: id })}` }));
  // Bredvid en egen docka behöver Scouts ett namn som skiljer dem åt.
  const forvald = { id: scouts, namn: dealrar.some(({ id, slag }) => slag === 'docka' && id !== scouts) ? bestall.scoutsDocka : graStudio.dealrar.docka, fraga: '' };
  return (
    <nav aria-label={ord.valjDealer}>
      <ul className="flex flex-wrap gap-2">
        {[forvald, ...andra].map(({ id, namn, fraga }) => (
          <li key={id ?? ''} className="min-w-0 max-w-full">
            <Lankknapp
              href={`${studioadress('/3-rorelser')}${fraga}`}
              aria-current={id === vald ? 'page' : undefined}
              className="aria-[current=page]:border-accent aria-[current=page]:bg-accent/10 aria-[current=page]:text-accent"
            >
              <span className="min-w-0 wrap-break-word">{namn}</span>
            </Lankknapp>
          </li>
        ))}
      </ul>
    </nav>
  );
}
