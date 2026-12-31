// Sidans HTML, skriven av servern. Valen är vanliga länkar, så att en adress alltid visar samma sak.
import type { Dockmapp } from '../dockmappen.ts';
import type { Provscenrad, Provval } from '../kontrakt.ts';
import { SCENER } from './lista.ts';

/** De fasta adresserna. Utöver dem svarar bara filmerna, se FILMADRESS, givarna, se GIVADRESS, dealerns rörelser, se bakadAdress, och händernas steg, se handAdress. */
export const ADRESSER = { sida: '/', kod: '/kod.js', docka: '/provdocka.glb', bord: '/provbord.glb', bordsfil: '/bord.glb', dealer: '/dealer/docka.glb' } as const;

/** Före de tolv första tecknen i en films avtryck och .mp4. Svarar bara när servern har ett paket. */
export const FILMADRESS = '/film/';

/** Före kortets id och .json: samma giv ur båda mapparna. Svarar bara när servern har dem. */
export const GIVADRESS = '/giv/';

/** En bakad rörelse, med och utan --docka. `nr` är löpnumret i listan. */
export const bakadAdress = (nr: number): string => `/dealer/${nr}.bakad`;

/** Ett steg i en hand, räknat från 1. Svarar bara för händerna i listan. */
export const handAdress = (id: string, steg: number): string => `/hand/${id}/${steg}.json`;

/** En hand i listan i scenen En hand. */
export type Handval = { readonly id: string; readonly namn: string; readonly antalSteg: number };
/** Det sidans kod behöver i scenen En hand, i `data-hand` på body. */
export type Handdata = Pick<Dockmapp, 'klipp' | 'vilor'> & { readonly hander: readonly Handval[] };

/** Det som listan och knapparna i scenen Dealern behöver. `rader` och `vilor` står också i `data-dealer` på body, för sidans kod. */
export type Dealerlista = Pick<Dockmapp, 'prov' | 'rader' | 'klipp' | 'vilor' | 'trasiga'>;

const TECKEN: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const saker = (text: string): string => text.replace(/[&<>"']/g, (tecken) => TECKEN[tecken] ?? '');

const EGEN_FARG = 'Egen färg';

type Vald = { scen: Provscenrad; val: Readonly<Record<string, string>>; okanda: readonly string[] };

const FARG = /^#[0-9a-f]{6}$/i;

/** Läser valen ur adressen. Ett okänt värde ger förvalet och en rad som säger det. */
export function lasVal(sok: URLSearchParams): Vald {
  const okanda: string[] = [];
  const valj = <T extends { id: string; namn: string }>(alla: readonly T[], id: string, egenFarg = false): T => {
    const [forval] = alla;
    if (!forval) throw new Error(`Listan har inget att välja för ${id}.`);
    const onskat = sok.get(id);
    const hittat = onskat === null ? forval : alla.find((en) => en.id === onskat);
    if (!hittat) {
      const varfor = egenFarg && onskat?.startsWith('#') ? 'är ingen färg. En färg skrivs som #1a7f4b' : 'finns inte';
      okanda.push(`”${onskat?.slice(0, 40)}” ${varfor}. Du ser ${forval.namn}.`);
    }
    return hittat ?? forval;
  };
  const scen = valj(SCENER, 'scen');
  const val = Object.fromEntries(
    scen.val.map(({ id, svar, egenFarg }: Provval) => {
      const onskat = sok.get(id) ?? '';
      if (egenFarg !== undefined && FARG.test(onskat)) return [id, onskat.toLowerCase()];
      return [id, valj(svar, id, egenFarg !== undefined).id];
    }),
  );
  return { scen, val, okanda };
}

type Lank = { till: Record<string, string>; namn: string; vald: boolean };
const lankrad = (namn: string, lankar: readonly Lank[], under = ''): string => `
      <nav aria-label="${saker(namn)}">
        <h2>${saker(namn)}</h2>
        <ul>${lankar
          .map(
            ({ till, namn: text, vald }) => `
          <li><a href="${saker(`${ADRESSER.sida}?${new URLSearchParams(till)}`)}"${vald ? ' aria-current="true"' : ''}>${saker(text)}</a></li>`,
          )
          .join('')}
        </ul>${under}
      </nav>`;

/** Ett vanligt formulär, så att färgen hamnar i adressen som de andra valen. */
const fargrad = ({ id, egenFarg = '' }: Provval, resten: Readonly<Record<string, string>>, vald: string | null): string => `
        <form action="${ADRESSER.sida}">${Object.entries(resten)
          .map(
            ([namn, varde]) => `
          <input type="hidden" name="${saker(namn)}" value="${saker(varde)}">`,
          )
          .join('')}
          <label>${EGEN_FARG} <input type="color" name="${saker(id)}" value="${saker(vald ?? '#1a7f4b')}"${vald ? ' aria-current="true"' : ''}></label>
          <button>${saker(egenFarg)}</button>
        </form>`;

/** Listan över rörelser, där värdet är radens nummer från 0, och knapparna. Scenen skriver rutan i `#rutan`, och varför en rörelse inte går i `#besked`. */
const dealerdel = ({ rader }: Dealerlista): string => `
      <section class="rorelsen">
        <h2 id="rorelsens-namn">Rörelse</h2>
        <select id="rorelse" aria-labelledby="rorelsens-namn">${rader
          .map(
            ({ namn }, i) => `
          <option value="${i}">${saker(namn)}</option>`,
          )
          .join('')}
        </select>
        <div class="knappar">
          <button id="spela" type="button">Spela</button>
          <button id="pausa" type="button">Pausa</button>
          <button id="bak" type="button">En ruta bak</button>
          <button id="fram" type="button">En ruta fram</button>
        </div>
        <p id="rutan"></p>
        <p id="besked" role="status"></p>
      </section>`;

const PROVDOCKANS_HAND = `
      <p class="dockan">Hon har bara film för ett kort. De andra korten glider själva till sin plats.</p>`;

/** Listan över händer och knapparna. Scenen skriver steget i `#steget`, varje moment i `#momenten` och det som gick fel i `#besked`. */
const handdel = (hander: readonly Handval[]): string => `
      <section class="handen">
        <h2 id="handens-namn">Hand</h2>
        <select id="hand" aria-labelledby="handens-namn">${hander
          .map(
            ({ id, namn }) => `
          <option value="${saker(id)}">${saker(namn)}</option>`,
          )
          .join('')}
        </select>
        <div class="knappar">
          <button id="spela" type="button">Spela</button>
          <button id="utan-klipp" type="button">Utan klipp</button>
        </div>
        <p id="steget"></p>
        <p id="besked" role="status"></p>
        <ol id="momenten" tabindex="0" aria-label="Det dealern gör"></ol>
      </section>`;

const dealerrad = ({ prov, trasiga }: Dealerlista): string => {
  const rader = [
    ...(prov ? ['Det här är en provdocka, eftersom dealerns filer saknas.'] : []),
    ...(trasiga ? [`${trasiga === 1 ? 'En rörelse' : `${trasiga} rörelser`} gick inte att läsa och finns inte i listan.`] : []),
  ];
  return rader.map((rad) => `
      <p class="dockan">${rad}</p>`).join('');
};

/**
 * `provbord` säger att bordets riktiga fil saknas, så att ett enkelt bord visas i dess ställe. `paket` säger att servern har
 * rörelsepaketets filmer, och `gammal` att den dessutom har den äldre mappen. `dealer` är dealerns rörelser, och `hander` är
 * händerna i scenen En hand.
 */
export function sidansHtml(
  sok: URLSearchParams,
  { provbord, paket, gammal = false, dealer, hander = [] }: {
    provbord: boolean; paket: boolean; gammal?: boolean; dealer?: Dealerlista; hander?: readonly Handval[];
  },
): string {
  const { scen, val, okanda } = lasVal(sok);
  const dealern = scen.id === 'dealern' ? dealer : undefined;
  const handen = scen.id === 'handen' ? dealer : undefined;
  const handdata = handen && ({ klipp: handen.klipp, vilor: handen.vilor, hander } satisfies Handdata);
  const scenrad =
    SCENER.length > 1
      ? lankrad('Scen', SCENER.map(({ id, namn }) => ({ till: { scen: id }, namn, vald: id === scen.id })))
      : '';
  const valrad = (ettVal: Provval): string => {
    const { id, namn, svar, egenFarg } = ettVal;
    const { [id]: vald = '', ...andra } = val;
    const resten = { scen: scen.id, ...andra };
    return lankrad(
      namn,
      svar.map((ett) => ({ till: { ...resten, [id]: ett.id }, namn: ett.namn, vald: vald === ett.id })),
      egenFarg === undefined ? '' : fargrad(ettVal, resten, FARG.test(vald) ? vald : null),
    );
  };

  // Titeln och bildens text säger också vad som är valt. Det syns annars bara på länken.
  const valt = scen.val.map(({ id, svar }) => svar.find((ett) => ett.id === val[id])?.namn ?? EGEN_FARG).join(', ');
  const rubrik = saker(valt ? `${scen.namn}: ${valt}` : scen.namn);

  return `<!doctype html>
<html lang="sv">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${rubrik}</title>
<link rel="icon" href="data:,">
<style>${STIL}</style>
<script type="module" src="${ADRESSER.kod}"></script>
</head>
<body data-lage="laddar" data-scen="${saker(scen.id)}" data-val="${saker(JSON.stringify(val))}"${paket ? ' data-paket="ja"' : ''}${gammal ? ' data-gammal="ja"' : ''}${
    dealern ? ` data-dealer="${saker(JSON.stringify({ rader: dealern.rader, vilor: dealern.vilor }))}"` : ''
  }${handdata ? ` data-hand="${saker(JSON.stringify(handdata))}"` : ''}>
  <main>
    <header>
      <h1>${saker(scen.namn)}</h1>
      <p>${saker(scen.text)}</p>${
        provbord && scen.id !== 'provdockan' && scen.id !== 'jamfor'
          ? `
      <p class="provbord">Ett enkelt provbord visas, eftersom bordets fil saknas.</p>`
          : ''
      }${
        scen.id === 'paketfilmen'
          ? `
      <p class="filmen">${
        paket && val.genomskinlighet !== 'mask'
          ? 'Dealern är filmad. Kortet i handen är vitt tills dealern har lagt det på sin plats. Skon och slasken är också filmens, med tunna streck i kanten, tills våra egna finns.'
          : `Dealern är en ritad fyrkant, eftersom ${paket ? 'paketets filmer inte har någon mask' : 'filmerna saknas'}.`
      }</p>`
          : ''
      }${dealern ? dealerrad(dealern) : ''}${handen ? dealerrad(handen) + (handen.prov ? PROVDOCKANS_HAND : '') : ''}${
        scen.id === 'jamfor'
          ? `
      <p class="filmen">${
        gammal
          ? 'Bilderna är filmade, den gamla längre ifrån men visad i samma skala. De slutar visa kortet när det har landat.'
          : 'Bilderna är ritade, eftersom filmerna saknas.'
      } Avståndet mäts från fingertoppens mitt, så några millimeter är kontakt. Ramen visar var det lagda kortet ligger.</p>`
          : `
      <p class="stilla">Bilden står still, eftersom du har valt mindre rörelse på din enhet.</p>`
      }
    </header>
    <div class="scen">
      <canvas id="yta" role="img" aria-label="${rubrik}"></canvas>
      <p class="laddar">Laddar</p>
      <p id="fel" role="alert"></p>
    </div>
    <div class="val">${scen.id === 'jamfor' ? JAMFOR : ''}${okanda.map((rad) => `
      <p class="okand">${saker(rad)}</p>`).join('')}${dealern ? dealerdel(dealern) : ''}${handen ? handdel(hander) : ''}${scenrad}${scen.val.map(valrad).join('')}
    </div>
  </main>
</body>
</html>
`;
}

/** Knapparna och talen i Gammalt och nytt. Scenen fyller i dem. */
const JAMFOR = `
      <div class="stega">
        <button type="button" id="spela">Spela</button>
        <button type="button" id="bakat">En ruta bakåt</button>
        <button type="button" id="framat">En ruta framåt</button>
      </div>
      <dl>
        <dt>Ruta</dt><dd id="tal-ruta"></dd>
        <dt>Gammal, hand till kort</dt><dd id="tal-gammal"></dd>
        <dt>Ny, hand till kort</dt><dd id="tal-ny"></dd>
        <dt>Händerna skiljer som mest</dt><dd id="tal-skiljer"></dd>
      </dl>`;

const STIL = `
:root { color-scheme: dark; --black: #0a0b0d; --yta: #121418; --kant: #2a2f37; --text: #f2f1ed; --svag: #a3a59f; --lime: #d6ff3a; }
* { box-sizing: border-box; margin: 0; }
body { background: var(--black); color: var(--text); font: 16px/1.5 system-ui, sans-serif; }
main { display: grid; gap: 20px; padding: 20px 16px 32px; }
h1 { font-size: clamp(44px, 13vw, 76px); font-weight: 800; line-height: 1; letter-spacing: -.04em; color: var(--lime); }
header p { margin-top: 12px; max-width: 34ch; }
.stilla { display: none; }
@media (prefers-reduced-motion: reduce) { .stilla { display: block; } }
.scen { position: relative; height: min(110vw, 56svh); min-height: 260px; overflow: hidden; border: 1px solid var(--kant); border-radius: 6px; }
canvas { display: block; width: 100%; height: 100%; }
.laddar, #fel { position: absolute; inset: 0; padding: 20px; background: var(--yta); overflow: auto; overflow-wrap: anywhere; white-space: pre-wrap; }
.laddar { color: var(--svag); }
#fel { display: none; }
body:not([data-lage="laddar"]) .laddar { display: none; }
body[data-lage="fel"] #fel { display: block; }
.val { display: grid; gap: 20px; align-content: start; }
.okand, .provbord, .filmen, .dockan { border-left: 3px solid var(--lime); padding-left: 12px; overflow-wrap: anywhere; }
h2 { font-size: 16px; font-weight: 600; margin-bottom: 8px; }
ul { display: grid; gap: 8px; padding: 0; list-style: none; }
form { display: grid; gap: 8px; margin-top: 8px; }
label { justify-content: space-between; }
button { background: none; font: inherit; cursor: pointer; }
.stega { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.stega #spela { grid-column: 1 / -1; background: var(--lime); border-color: var(--lime); color: var(--black); }
.stega #spela:hover { border-color: var(--text); }
dt { color: var(--svag); }
dd { min-height: 24px; margin-bottom: 8px; font-weight: 600; font-variant-numeric: tabular-nums; }
input[type="color"] { width: 72px; height: 32px; padding: 0; border: 0; background: none; }
a, label, button { display: flex; align-items: center; min-height: 48px; padding: 8px 16px; border: 1px solid var(--kant); border-radius: 6px; color: var(--text); font-weight: 600; text-decoration: none; }
a:hover, button:hover { border-color: var(--lime); }
a[aria-current], label:has([aria-current]) { background: var(--lime); border-color: var(--lime); color: var(--black); }
:focus-visible { outline: 3px solid var(--text); outline-offset: 3px; }
select { width: 100%; min-height: 48px; padding: 8px 12px; border: 1px solid var(--kant); border-radius: 6px; background: var(--yta); color: var(--text); font: inherit; }
.knappar { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 8px 0; }
.knappar button { justify-content: center; }
#momenten { max-height: 40svh; overflow: auto; padding: 0 0 0 2.2em; color: var(--svag); }
#steget { min-height: 1.5em; }
#rutan { min-height: 1.5em; color: var(--svag); font-variant-numeric: tabular-nums; }
@media (min-width: 860px) {
  main { grid-template: auto 1fr / 320px minmax(0, 1fr); gap: 32px; min-height: 100svh; padding: 32px; }
  h1 { font-size: 56px; }
  .scen { grid-area: 1 / 2 / 3 / 3; position: sticky; top: 32px; align-self: start; height: calc(100svh - 64px); min-height: 480px; }
  canvas { position: absolute; inset: 0; }
}
`;
