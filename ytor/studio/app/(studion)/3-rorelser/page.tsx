import type { Tx } from '@scout/grund-databas';
import { lasDockor } from '@scout/innehall-dockor/lagring';
import { lasDealernsKartfilmer, lasFilmdealrarnasKlipp } from '@scout/innehall-filmklipp/lagring';
import { Lankknapp } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Arbetssida } from '../../../delar/arbetssida.tsx';
import { type Dealerlank, Dealervalet } from '../../../delar/dealervalet.tsx';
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
import { Filmkarta } from './filmruta.tsx';
import type { Filmunderlag } from './filmscen.ts';
import { Kartan } from './kartan.tsx';
import { type Egendocka, flyttmal, kartanFor, lasDealerkarta, lasKartdealrar, medFilmerna, type Serverkarta } from './underlag.ts';

const text = studio.steg['3-rorelser'];

export const metadata: Metadata = { title: text.namn };

const filadress = (id: string): string => studioadress(`/api/fil/${id}`);

/**
 * Förvalen ur steg 4: det första bordet, den första skon och slasken. Null när bordet, dockan eller filmerna saknar adress. En egen
 * docka spelas ur sina egna filer, och går inte att spela förrän hennes vila är färdig.
 */
function spelunderlag(egen?: Egendocka): { dockan: Spelunderlag | null; filmen: Filmunderlag | null } {
  const { bord: bordsfil, docka: scouts, film: filer } = lasFiler();
  const { bord: [bord], skor: [sko], slaskar: [slask] } = byggUtbud(null);
  if (!bordsfil || !bord || !sko || !slask) return { dockan: null, filmen: null };
  const bordet = { bordsfil, bord, sko, slask };
  const filmen = filer === null ? null : { ...bordet, filer };
  if (!egen) return { dockan: scouts ? { ...bordet, dockfiler: scouts } : null, filmen };
  return { dockan: egen.telefon && egen.vila ? { ...bordet, dockfiler: filadress(''), docka: filadress(egen.telefon), vila: egen.vila } : null, filmen };
}

/** `iGraStudio`: filmdealern har klipp som spelas i steg 4. Det har bara en godkänd version av henne. */
type Underlag = { dealrar: readonly Kartdealer[]; scouts: string | null; karta: Serverkarta | null; iGraStudio: boolean; okand: boolean };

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
  const karta = vald && await lasDealerkarta(tx, vald, egna.find(({ id }) => id === vald.id));
  const okand = onskad !== null && !hittad;
  if (karta?.dealer.slag !== 'film') return { dealrar, scouts, karta, iGraStudio: false, okand };
  const { id } = karta.dealer;
  // Filmerna läses bara här. Steg 4 läser samma karta, och får aldrig ett ogranskat klipp.
  const medFilm = medFilmerna(karta, await lasDealernsKartfilmer(tx, id));
  return { dealrar, scouts, karta: medFilm, iGraStudio: (await lasFilmdealrarnasKlipp(tx)).some(({ dealer }) => dealer === id), okand };
}

/** Dealern som en docka att beställa klipp för. Null för en filmdealer och utan dealer. */
function dockan(karta: Serverkarta | null): (Kartdocka & { namn: string }) | null {
  if (karta?.dealer.slag !== 'docka') return null;
  const { dealer: { namn }, egen } = karta;
  // Rutan säger «Scouts docka», som väljaren gör bredvid en egen docka.
  return egen ? { slag: 'egen', namn, harDocka: egen.harDocka, fardiga: egen.fardiga } : { slag: 'standard', namn: bestall.scoutsDocka };
}

export default skyddadSida<Underlag>('/3-rorelser', ({ aktor, data: { dealrar, scouts, karta, iGraStudio, okand } }) => {
  const egen = karta?.egen;
  // Varför en egen docka inte går att spela än, med vägen dit det går att göra något åt.
  const saknar = egen && !egen.harDocka ? bestall.utanDocka : egen && egen.fardiga === 0 ? bestall.utanRorelser : null;
  const lankar = dealerlankarna(dealrar, scouts);
  return (
    <Skal aktor={aktor} aktuellt={3}>
      <Arbetssida
        steg={3} rubrik={text.namn} ingress={text.ingress}
        atgarder={<Lankknapp href={studioadress('/3-rorelser/tagning')} storlek="stor">{tagning.rubrik}</Lankknapp>}
      >
        {lankar === null && !okand && !saknar ? null : (
          <div className="flex min-w-0 flex-col items-start gap-5">
            {lankar === null ? null : <Dealervalet namn={ord.valjDealer} dealrar={lankar} vald={karta?.dealer.id ?? null} />}
            {okand ? <p className="text-md text-pretty text-varning">{ord.okandDealer}</p> : null}
            {saknar && karta ? (
              <div data-docka-saknar className="flex min-w-0 flex-col items-start gap-3">
                <p className="text-md text-pretty text-varning">{saknar}</p>
                <Lankknapp href={studioadress(`/2-docka?${new URLSearchParams({ dealer: karta.dealer.id })}`)}>{bestall.tillSteg2}</Lankknapp>
              </div>
            ) : null}
          </div>
        )}
        <Dealernskarta karta={karta} iGraStudio={iGraStudio} />
        <p className="text-base text-svag">{text.byggs}</p>
        <Stegnav id="3-rorelser" />
      </Arbetssida>
    </Skal>
  );
}, (tx, _aktor, sok) => lasUnderlaget(tx, sok));

/** Dealrarna att välja bland. Null när bara Scouts docka finns: då är det inget att välja. */
function dealerlankarna(dealrar: readonly Kartdealer[], scouts: string | null): readonly Dealerlank[] | null {
  const andra = dealrar.filter(({ id }) => id !== scouts);
  if (andra.length === 0) return null;
  const har = studioadress('/3-rorelser');
  return [
    // Scouts docka har ingen fråga i adressen: hon är förvald, också innan hon är inlagd. Bredvid en egen docka behöver hon ett namn som skiljer dem åt.
    { id: scouts, namn: andra.some(({ slag }) => slag === 'docka') ? bestall.scoutsDocka : graStudio.dealrar.docka, href: har },
    ...andra.map(({ id, namn }) => ({ id, namn, href: `${har}?${new URLSearchParams({ dealer: id })}` })),
  ];
}

/** Kartan, och runt den det som en filmdealers klipp spelas med. */
function Dealernskarta({ karta, iGraStudio }: Pick<Underlag, 'karta' | 'iGraStudio'>) {
  const egen = karta?.egen;
  const { dockan: spelas, filmen } = spelunderlag(egen);
  const underlag = kartanFor(karta);
  const kartan = (
    <Kartan
      {...underlag} spelas={spelas} medSpar={egen ? [] : lasSparen()} dealerId={karta?.dealer.id ?? null} flyttar={flyttmal(karta, underlag.rutor)}
      docka={dockan(karta)}
    />
  );
  return karta?.dealer.slag === 'film' ? <Filmkarta underlag={filmen} iGraStudio={iGraStudio}>{kartan}</Filmkarta> : kartan;
}
