import type { Tx } from '@scout/grund-databas';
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
import { Kartan } from './kartan.tsx';
import { flyttmal, kartanFor, lasDealerkarta, lasKartdealrar, type Serverkarta } from './underlag.ts';

const text = studio.steg['3-rorelser'];

export const metadata: Metadata = { title: text.namn };

/** Förvalen ur steg 4: det första bordet, den första skon och slasken. Null när bordet eller dockan saknar adress. */
function spelunderlag(): Spelunderlag | null {
  const { bord: bordsfil, docka: dockfiler } = lasFiler();
  const { bord: [bord], skor: [sko], slaskar: [slask] } = byggUtbud(null);
  return bordsfil && dockfiler && bord && sko && slask ? { bordsfil, dockfiler, bord, sko, slask } : null;
}

type Underlag = { dealrar: readonly Kartdealer[]; karta: Serverkarta | null; okand: boolean };

/** Dockan är förvald. Är hon inte inlagd, och ingen annan är vald, visas standardlistan utan något att välja. */
async function lasUnderlaget(tx: Tx, sok: URLSearchParams): Promise<Underlag> {
  const dealrar = await lasKartdealrar(tx);
  const onskad = sok.get('dealer');
  const hittad = dealrar.find(({ id }) => id === onskad);
  const vald = hittad ?? dealrar.find(({ slag }) => slag === 'docka') ?? null;
  return { dealrar, karta: vald && await lasDealerkarta(tx, vald), okand: onskad !== null && !hittad };
}

export default skyddadSida<Underlag>('/3-rorelser', ({ aktor, data: { dealrar, karta, okand } }) => {
  const underlag = kartanFor(karta);
  return (
  <Skal aktor={aktor} aktuellt={3}>
    <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
      <div className="flex min-w-0 flex-col items-start gap-6">
        <Lankknapp href={studioadress('/3-rorelser/tagning')}>{tagning.rubrik}</Lankknapp>
        <Dealrarna dealrar={dealrar} vald={karta?.dealer.id ?? null} />
        {okand ? <p className="text-md text-pretty text-varning">{ord.okandDealer}</p> : null}
      </div>
      <Kartan {...underlag} spelas={spelunderlag()} medSpar={lasSparen()} dealerId={karta?.dealer.id ?? null} flyttar={flyttmal(karta, underlag.rutor)} />
      <p className="text-base text-svag">{text.byggs}</p>
      <Stegnav id="3-rorelser" />
    </Sida>
  </Skal>
  );
}, (tx, _aktor, sok) => lasUnderlaget(tx, sok));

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
