# 5.0 PR 1: utseendet och entrén

**Slutsats:** paketet `visning/utseende` får färger, typsnitt och de första komponenterna, och `/` blir en mörk entré i bläck och lime med ett spelbord i bild. Tre delar, omkring 1 400 rader med prov (skattat). **En sak kräver ledarens ja före slutkontrollen:** raden `"jsx": "react-jsx"` i rotens `tsconfig.json` (avsnitt 5).

## 1. Innehåll

| Fil i `visning/utseende/` | Vad | Rader (skattat) |
|---|---|---:|
| `package.json`, `LAS-MIG.md` | Dörrarna i avsnitt 3, `react` 19.3.0. Hur en sida använder utseendet | 70 |
| `stil.css` | Tailwind, `@source` för paketet, färger, storlekar, hörn, tre `@font-face` mot de latinska filerna, fokus, mindre rörelse, tvingade färger | 150 |
| `klassnamn.ts` | Slår ihop klasser. Känner till våra egna storlekar | 20 |
| `belopp.ts` | Hela ören till text. Den enda formateraren | 45 |
| `ordlista.ts` | Orden som inte får synas, och en funktion som hittar dem | 40 |
| `ikoner.ts` | De ikoner vi använder, med svenska namn. Bara här läses `lucide-react` | 10 |
| `index.ts` | Släpper ut komponenterna | 15 |
| `knapp.tsx` | Knapp, Länkknapp, Ikonknapp | 120 |
| `falt.tsx` | Fält med etikett, hjälp och fel | 75 |
| `kort.tsx` | Kort och Sektion | 65 |
| `valkort.tsx` | Stort kort att välja, som länk eller knapp | 55 |
| `rad.tsx` | Märke, Snurra, Listrad | 85 |
| `lagen.tsx` | Tomt, fel och väntar | 80 |
| `skal.tsx` | Märke och ordmärke, sidhuvud med meny, sida med rubrik, sidfot | 120 |
| `prov/*.test.ts` | Avsnitt 4 | 200 |

| Fil i `ytor/webb/` | Vad | Rader (skattat) |
|---|---|---:|
| `postcss.config.json` | Slår på Tailwind | 5 |
| `package.json` | Beroendet `@scout/visning-utseende`. `bygg` blir `next build && node prov/byggd-css.ts` | 3 |
| `prov/byggd-css.ts` | Fäller bygget om en klass ur `visning/utseende` saknas i den byggda stilfilen. Körs i `bygg`, eftersom proven i CI körs utan bygge | 35 |
| `app/layout.tsx` | Läser `@scout/visning-utseende/stil.css`. `app/stil.css` raderas. Sökmotorer är fortfarande utestängda | 5 |
| `app/page.tsx` | Entrén | 70 |
| `delar/bordsbild.tsx` | Bordet som SVG: filt, sju platser, några kort och marker. Ingen person. Rollvalet och lobbyn använder samma bild senare | 120 |
| `texter/spelare/entre.ts` | Entréns ord på svenska | 20 |
| `prov/texter.test.ts` | Provar orden mot ordlistan | 30 |
| `next.config.ts`, `LAS-MIG.md` | `frame-ancestors 'self'`, eftersom sidan nu har knappar. Stycket om stommen byts | 20 |

**Regler för byggarna**

- `.tsx` ritar bara. Det som går att räkna ut ligger i `.ts`, eftersom Node inte kör `.tsx`.
- Vanliga `<a>` i utseendet, inget beroende av Next. En sida som vill använda Nexts länk tar `knappklass()`.
- Tailwinds egna färger och textstorlekar stängs av (`--color-*: initial`, `--text-*: initial`), så att bara våra finns.
- Tryckyta minst 44 px. Rund knapp på entrén, hörn på 8 px på personalens sidor. En fylld knapp per vy.
- Inga namn, bilder eller filmer ur casino. Bordets kod där tar in personer och rum: bara formen följer med.

**Lämnas till senare**

| Vad | Till |
|---|---|
| `/visning`, tabell, nyckeltal, flikar, segment, av och på, mätare, stegrad | PR 6a |
| Dialog, rullista, kvitto, tipstext. Ikonknappens namn läses bara av skärmläsare tills dess. Webbläsarprov av fokus och tvingade färger | PR 6b |
| `csp.ts`, 404-sidan, språkvalet och engelskan i `entre.ts`, `sidor.ts` | PR 2 |
| Flerradigt fält och teckenräknare | Den PR som behöver det |

Går leveransen mot 1 500 rader flyttas Listrad och Ikonknapp till 6a.

## 2. Det ägaren ser

`npm ci`, sedan `npm run dev --workspace @scout/ytor-webb -- --port 4400`, och öppna `http://localhost:4400`. Efter merge syns samma sida på webben.

- Överst: märket *scout/gaming*. Överrad, stor rubrik *Live blackjack* med andra raden i lime, och en mening om vad man gör. Bordet till höger, under texten på telefon.
- Två val: **Spela** (fylld i lime) och **Logga in**. `/lobby` och `/logga-in` finns inte än, så båda är avstängda och märkta *Kommer*, med raden *Vi bygger om. Snart går det att spela och logga in.* Ingen länk leder till en trasig sida. PR 3a öppnar Logga in och 5.2 PR 2 öppnar Spela.
- Nederst: *18+ · Demo utan riktiga pengar*.

Komponenterna som entrén inte använder syns först i 6a. Slutkontrollen ritar dem på en tillfällig sida som inte committas och tittar på dem i 1440, 390 och 320 px. PR:en får casinos förlaga och den nya sidan bredvid varandra i dator- och telefonbredd.

## 3. Dörrar

`exports` i `@scout/visning-utseende`: `.`, `./belopp`, `./klassnamn`, `./ordlista`, `./ikoner`, `./stil.css`. De rena filerna har egna dörrar, eftersom `.` läser `.tsx` och därför inte går att läsa från ett prov.

```ts
// ./belopp   Bara ett säkert heltal är ett belopp. Allt annat, och en valuta som saknas, blir '—'.
export type Sprak = 'sv' | 'en';
export function belopp(oren: unknown, valuta: string | null | undefined, sprak?: Sprak): string;
export function antal(tal: unknown, sprak?: Sprak): string;
// ./klassnamn
export function klassnamn(...klasser: ClassValue[]): string;   // ClassValue ur clsx
// ./ordlista
export const FORBJUDNA_ORD: readonly string[];
export function hittaForbjudnaOrd(text: string): string[];     // ordets början räcker: "sessionen" fälls
// ./ikoner
export { PilHoger, Varningsikon };                             // LucideIcon

// .   (alla komponenter svarar ReactElement)
export type Knappval = { slag?: 'primar' | 'sekundar' | 'tyst' | 'fara'; storlek?: 'mellan' | 'stor'; rund?: boolean; className?: string };
export function knappklass(val?: Knappval): string;
type Ikoner = { ikon?: ReactNode; ikonEfter?: ReactNode };
export function Knapp(p: ComponentPropsWithRef<'button'> & Knappval & Ikoner & { laddar?: boolean });
export function Lankknapp(p: ComponentPropsWithRef<'a'> & Knappval & Ikoner & { kommer?: boolean }); // kommer: avstängd knapp med märket Kommer
export function Ikonknapp(p: Omit<ComponentPropsWithRef<'button'>, 'children'> & Knappval & { namn: string; ikon: ReactNode; laddar?: boolean });
export function Falt(p: ComponentPropsWithRef<'input'> & { etikett: string; hjalp?: ReactNode; fel?: ReactNode });
export function Kort(p: ComponentPropsWithRef<'div'> & { vald?: boolean });
export function Sektion(p: { rubrik: ReactNode; rad?: ReactNode; atgarder?: ReactNode; className?: string; children?: ReactNode });
export function Valkort(p: { rubrik: string; rad?: string; ikon?: ReactNode; className?: string } &
  ({ href: string; kommer?: boolean } | { vald: boolean; onClick: () => void }));
export type Ton = 'neutral' | 'accent' | 'godkant' | 'varning' | 'fel';
export function Marke(p: { ton?: Ton; className?: string; children: ReactNode });
export function Snurra(p: { namn?: string; className?: string });
export function Listrad(p: { rubrik: ReactNode; rad?: ReactNode; bild?: ReactNode; atgarder?: ReactNode; href?: string });
export function Tomt(p: { rubrik: string; ikon?: ReactNode; atgard?: ReactNode; children?: ReactNode });
export function Fel(p: { rubrik?: string; atgard?: ReactNode; children?: ReactNode });               // förval "Det gick inte"
export function Vantar(p: { namn?: string; className?: string });
export type Menyval = { namn: string; href: string; aktuell?: boolean };
export function Varumarke(p: { className?: string });
export function Sidhuvud(p: { hem: string; meny?: readonly Menyval[]; hoger?: ReactNode });
export function Sida(p: { rubrik?: ReactNode; ingress?: ReactNode; atgarder?: ReactNode; className?: string; children: ReactNode });
export function Sidfot(p: { children: ReactNode });
```

Färgerna heter `bakgrund`, `yta`, `upphojd`, `dampad`, `skrift`, `svag`, `linje`, `faltkant`, `accent`, `pa-accent`, `godkant`, `varning`, `fel`, `bordsgron`, med värdena i förplanen. Textstorlekarna heter `2xs` till `2xl` (11 till 26 px), `sidrubrik` och `storrubrik`. Typsnitten heter `rubrik`, `text` och `tal`.

## 4. Prov

| Prov | Fall | Ur | Fäller |
|---|---:|---|---|
| `belopp.test.ts` | 2 flyttade, 3 nya | gamla `economy-journal.test`: format per valuta, och trasiga tal | Fel med faktor 100, ett oläsbart tal som blir 0, minus, engelska, ett bråktal ören |
| `klassnamn.test.ts` | 2 nya | – | `text-skrift` och `text-sidrubrik` slår ut varandra; den sista av två lika vinner inte |
| `farger.test.ts` | 3 nya | – | Text under 4,5:1 eller fält och fokus under 3:1 på någon av de tre ytorna, räknat ur `stil.css`. En färg skriven direkt i en komponent |
| `ordlista.test.ts` | 3 nya | – | Böjda ord och versaler missas; `planera` fälls för `lane` |
| `ytor/webb/prov/texter.test.ts` | 2 nya | – | Ett förbjudet ord i `texter/`, eller en tom sökning |
| `ytor/webb/prov/byggd-css.ts` | i `bygg` | – | `@source` som saknas. Byggaren tar bort raden en gång och ser att bygget faller |

Förplanen räknar 3 flyttade fall ur `economy-journal`. Bara 2 gäller belopp. Det tredje gäller händelsernas namn och hör till `handelser.ts` i 5.3 PR 5. De två om summor per period görs av etapp 4:s rapporter.

## 5. Beroenden, gränser och till ledaren

- **Beroenden:** inga nya i låsfilen. `react` 19.3.0 (finns redan) skrivs in i `visning/utseende`, och `@scout/visning-utseende` 0.0.0 i `ytor/webb`. `package-lock.json` ändras bara i de två paketens poster, med `npm install`.
- **`granser.json`:** ingen ändring. `ytor` får redan läsa `visning`.

**Till ledaren**

1. **Kräver ja:** rotens `tsconfig.json` behöver `"jsx": "react-jsx"` i `compilerOptions`. Utan raden faller varje `.tsx` i `visning/` med TS17004 (mätt i F1). Förplanen ger inte leveransen filen, så ingen byggare ändrar den. Till dess provas komponenterna med webbens egen typkontroll, som läser dem genom importen. Rotens `npm run typer`, och därmed `npm run kontroll`, är röd tills raden finns. Slutkontrollen committar inte som grön utan den. 5.1 behöver samma rad för sina `.tsx`.
2. Knapparna på entrén är avstängda tills sidorna finns. Förplanen säger inte vad som händer fram till dess.
3. Går 5.1 in före: kör `npm install` på nytt i den gren som går in sist.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `grund` | `visning/utseende/`: `package.json`, `LAS-MIG.md`, `*.css`, `*.ts` utom `index.ts`, `prov/`. `ytor/webb/`: `package.json`, `postcss.config.json`, `prov/byggd-css.ts`. `package-lock.json` | Inget. **Skriver först av allt** `package.json`, `klassnamn.ts`, `ikoner.ts` och namnen i `stil.css`, och kör `npm install` |
| `komponenter` | `visning/utseende/`: `index.ts` och alla `.tsx` | Läser `grund`s dörr. Skriver först `knapp.tsx`, `skal.tsx` och `index.ts` |
| `entre` | `ytor/webb/`: `app/`, `delar/`, `texter/`, `prov/texter.test.ts`, `next.config.ts`, `LAS-MIG.md` | Börjar med bordsbilden och texterna. Läser sedan de andras dörrar enligt avsnitt 3 |

Ändras en signatur i avsnitt 3 skriver delen det i sitt kvitto. Ingen annan del än `grund` kör `npm install`.
