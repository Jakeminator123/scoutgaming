import type { Tx } from '@scout/grund-databas';
import { lasDealernsKartfilmer, lasFilmdealrarnasKlipp } from '@scout/innehall-filmklipp/lagring';
import { Lankknapp, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler, lasSparen } from '../../../filer.ts';
import type { Kartdealer } from '../../../klippvalsrutter.ts';
import { skyddadSida } from '../../../sida.ts';
import { studioadress } from '../../../steg.ts';
import { graStudio } from '../../../texter/gra-studio.ts';
import { kartan as ord } from '../../../texter/kartan.ts';
import { studio } from '../../../texter/studio.ts';
import { tagning } from '../../../texter/tagning.ts';
import { byggUtbud } from '../../../utbud.ts';
import type { Spelunderlag } from './dockscen.ts';
import { Filmkarta } from './filmruta.tsx';
import type { Filmunderlag } from './filmscen.ts';
import { Kartan } from './kartan.tsx';
import { flyttmal, kartanFor, lasDealerkarta, lasKartdealrar, medFilmerna, type Serverkarta } from './underlag.ts';

const text = studio.steg['3-rorelser'];

export const metadata: Metadata = { title: text.namn };

/** Förvalen ur steg 4: det första bordet, den första skon och slasken. Null när bordet, dockan eller filmerna saknar adress. */
function spelunderlag(): { dockan: Spelunderlag | null; filmen: Filmunderlag | null } {
  const { bord: bordsfil, docka: dockfiler, film: filer } = lasFiler();
  const { bord: [bord], skor: [sko], slaskar: [slask] } = byggUtbud(null);
  if (!bordsfil || !bord || !sko || !slask) return { dockan: null, filmen: null };
  const bordet = { bordsfil, bord, sko, slask };
  return { dockan: dockfiler ? { ...bordet, dockfiler } : null, filmen: filer === null ? null : { ...bordet, filer } };
}

/** `iGraStudio`: filmdealern har klipp som spelas i steg 4. Det har bara en godkänd version av henne. */
type Underlag = { dealrar: readonly Kartdealer[]; karta: Serverkarta | null; iGraStudio: boolean; okand: boolean };

/** Dockan är förvald. Är hon inte inlagd, och ingen annan är vald, visas standardlistan utan något att välja. */
async function lasUnderlaget(tx: Tx, sok: URLSearchParams): Promise<Underlag> {
  const dealrar = await lasKartdealrar(tx);
  const onskad = sok.get('dealer');
  const hittad = dealrar.find(({ id }) => id === onskad);
  const vald = hittad ?? dealrar.find(({ slag }) => slag === 'docka') ?? null;
  const karta = vald && await lasDealerkarta(tx, vald);
  const okand = onskad !== null && !hittad;
  if (karta?.dealer.slag !== 'film') return { dealrar, karta, iGraStudio: false, okand };
  const { id } = karta.dealer;
  // Filmerna läses bara här. Steg 4 läser samma karta, och får aldrig ett ogranskat klipp.
  const medFilm = medFilmerna(karta, await lasDealernsKartfilmer(tx, id));
  return { dealrar, karta: medFilm, iGraStudio: (await lasFilmdealrarnasKlipp(tx)).some(({ dealer }) => dealer === id), okand };
}

export default skyddadSida<Underlag>('/3-rorelser', ({ aktor, data: { dealrar, karta, iGraStudio, okand } }) => (
  <Skal aktor={aktor} aktuellt={3}>
    <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
      <div className="flex min-w-0 flex-col items-start gap-6">
        <Lankknapp href={studioadress('/3-rorelser/tagning')}>{tagning.rubrik}</Lankknapp>
        <Dealrarna dealrar={dealrar} vald={karta?.dealer.id ?? null} />
        {okand ? <p className="text-md text-pretty text-varning">{ord.okandDealer}</p> : null}
      </div>
      <Dealernskarta karta={karta} iGraStudio={iGraStudio} />
      <p className="text-base text-svag">{text.byggs}</p>
      <Stegnav id="3-rorelser" />
    </Sida>
  </Skal>
), (tx, _aktor, sok) => lasUnderlaget(tx, sok));

/** Dealern väljs med en länk, så att en skickad adress visar samma karta. Finns bara dockan är det inget att välja. */
function Dealrarna({ dealrar, vald }: { dealrar: readonly Kartdealer[]; vald: string | null }) {
  const filmdealrar = dealrar.filter(({ slag }) => slag === 'film');
  if (filmdealrar.length === 0) return null;
  const dockan = { id: dealrar.find(({ slag }) => slag === 'docka')?.id ?? null, namn: graStudio.dealrar.docka, fraga: '' };
  return (
    <nav aria-label={ord.valjDealer}>
      <ul className="flex flex-wrap gap-2">
        {[dockan, ...filmdealrar.map(({ id, namn }) => ({ id, namn, fraga: `?${new URLSearchParams({ dealer: id })}` }))].map(({ id, namn, fraga }) => (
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

/** Kartan, och runt den det som en filmdealers klipp spelas med. */
function Dealernskarta({ karta, iGraStudio }: Pick<Underlag, 'karta' | 'iGraStudio'>) {
  const { dockan, filmen } = spelunderlag();
  const underlag = kartanFor(karta);
  const kartan = <Kartan {...underlag} spelas={dockan} medSpar={lasSparen()} dealerId={karta?.dealer.id ?? null} flyttar={flyttmal(karta, underlag.rutor)} />;
  return karta?.dealer.slag === 'film' ? <Filmkarta underlag={filmen} iGraStudio={iGraStudio}>{kartan}</Filmkarta> : kartan;
}
