# 6.7-F1: Reglage, Prisruta och Jamfor

**Slutsats:** tre nya delar i `visning/utseende`, omkring 480 rader med prov (skattat; förplanen sade 350). Inget nytt beroende, ingen ny dörr i `package.json` och ingen ändring i `granser.json`. Leveransen byggs av en hand, eftersom den är liten och delarna delar `index.ts` och `LAS-MIG.md`.

## 1. Innehåll

Allt ligger i `visning/utseende`.

| Fil | Gör | Rader |
|---|---|---:|
| `reglagelage.ts` | Ny. Värdet på närmaste steg inom gränserna, och hur långt reglaget är fyllt | 35 |
| `reglage.tsx` | Ny. Ett vanligt `<input type="range">` med etikett och värde i ord | 45 |
| `prisrutelage.ts` | Ny. Typerna, vad ett ja gäller för, och när krysset och knappen är låsta | 55 |
| `prisruta.tsx` | Ny, med `'use client'`. Ritar priset, krysset och knappen | 110 |
| `jamfor.tsx` | Ny. Två ytor bredvid varandra med ett namn under var | 30 |
| `belopp.ts` | `usd(cent)`: *5 USD*, *5,08 USD*. `belopp()` skriver *5,00 US$*, och planerna säger USD | +12 |
| `stil.css` | `@utility reglage`, sist i filen: spåret, fyllningen och handtaget i Chrome, Safari och Firefox. Tvingade färger får webbläsarens eget reglage | +50 |
| `index.ts` | Tre rader, sist | +3 |
| `LAS-MIG.md` | Tre rader sist i tabellen över delarna, och en rad om `usd` | +5 |
| `prov/reglagelage.test.ts`, `prov/prisrutelage.test.ts`, `prov/belopp.test.ts` | Avsnitt 4 | 135 |

**Avgöranden**

1. **Reglage är webbläsarens eget.** Piltangenter, Home, End och drag på telefon fungerar då utan egen kod. Tryckytan är 44 px hög. Förlagan är casinos `ui/Slider.tsx`.
2. **Ett ja gäller exakt det som visas, och ett köp.** Prisrutan håller själv krysset. Ändras ett pris, en mottagare eller en text faller krysset, och efter ett tryck på knappen krävs ett nytt ja. Då kan ingen sida glömma det.
3. **Priset kommer som hela cent, aldrig som färdig text.** Går ett av talen inte att läsa visas ett streck, och knappen är låst.
4. **Prisrutan räknar inget pris.** Pris, tak och spärrar kommer ur `grund/jobb` (6.4-F5). Räcker inte dagens tak säger sidan det med `last`.
5. **Prisrutan ser ut som köprutan i den klickbara visningen (6.7-0):** väntat pris stort, högsta pris bredvid, krediterna i liten text, sedan raderna, krysset och knappen.
6. **Jamfor staplar efter sin egen bredd,** inte skärmens, så att den också fungerar i kartans högerspalt. Rutorna är 4:3 som i visningen, och bilden syns hel.

**Lämnas med flit**

| Vad | Vem |
|---|---|
| Handens storlek: förplanen säger tre val, alltså `Segment` som redan finns | 6.7 |
| En stående form i `Jamfor` | Den som först behöver den, troligen 6.7-2 |
| Samma vinkel i två dockor, och att spela dem i takt | 6.6-1 och 6.7-2, i innehållet de lägger i rutorna |
| Prisets räkning, köpnyckeln, taken, samtycket och texterna | 6.4-F5, 6.4-5, 6.7-6, 6.8-3 |
| Visningens egna enkla varianter | Stryks av den PR som bygger den riktiga sidan |

## 2. Det ägaren kan se

Ingen sida ändras. Delarna syns först i 6.4-5 (Prisruta) och 6.6-1 (Reglage och Jamfor). Ingen sida i visningen samlar utseendets delar, så där finns inget att lägga till några rader på.

- Ledaren får skärmbilder av varje del i varje läge, 1280 och 390 px breda. De tas mot en tillfällig sida under `ytor/webb/app/visning/`, som raderas före committen.
- På den egna datorn, från repots rot: `node verktyg/prov.ts visning/utseende` visar proven vid namn.

| Del | Lägen på bild |
|---|---|
| Reglage | Lägst, mitt i, högst, avstängt, fokus från tangentbordet |
| Prisruta | Utan ja, med ja, laddar, låst med skäl, *Köp är avstängt*, bara pris utan köp |
| Jamfor | Två bilder, i full bredd och i en smal spalt |

## 3. Dörrar

`@scout/visning-utseende` får `Reglage`, `Prisruta` och `Jamfor`, och typerna `Prisuppgifter`, `Kopval` och `Jamforbild`. `@scout/visning-utseende/belopp` får `usd`. Lägesfilerna har ingen dörr, som `knapplage.ts`.

```ts
// belopp.ts
export function usd(cent: unknown, sprak?: Sprak): string; // oläsbart blir —

// reglagelage.ts
export type Skala = { min: number; max: number; steg: number };
/** andel är 0 till 1. En skala som inte går att använda ger min och 0, aldrig NaN. */
export function reglagelage(varde: number, skala: Skala): { varde: number; andel: number };

// reglage.tsx. text är värdet i ord, och det som skärmläsaren läser.
// Resten går till fältet: disabled, och onPointerUp och onKeyUp för ett Ångra per drag (6.6-1).
export function Reglage(p: Skala & { etikett: string; text: string; varde: number; onByt: (varde: number) => void }
  & Omit<ComponentPropsWithRef<'input'>, 'type' | 'value' | 'defaultValue' | 'min' | 'max' | 'step' | 'onChange' | 'aria-valuetext'>): ReactNode;

// prisrutelage.ts
export type Prisrad = { namn: string; cent: number; liten?: string }; // liten: krediterna
export type Prisuppgifter = {
  vantat: Prisrad;
  hogst: Prisrad;
  kvar: Prisrad;                                      // av dagens tak
  rader: readonly { namn: string; varde: string }[];  // vad som skickas, och till vem
  prislista: string;                                  // en rad med prislistans datum
};
export type Kopval =
  | { ja: string; knapp: string; onKop: () => void; laddar?: boolean; last?: string } // last: skälet, i ord
  | { avstangt: string };
/** Det ett ja gäller för: allt som visas, men inte laddar och last. */
export function avtryck(pris: Prisuppgifter, kop: Kopval): string;
export function koplage(pris: Prisuppgifter, kop: Kopval, jaFor: string | null):
  { kryssat: boolean; kryssLast: boolean; knappLast: boolean };

// prisruta.tsx. Utan kop visas bara priset (6.8-3).
export function Prisruta(p: { pris: Prisuppgifter; kop?: Kopval; className?: string }): ReactNode;

// jamfor.tsx
export type Jamforbild = { namn: string; bild: ReactNode };
export function Jamfor(p: { forst: Jamforbild; sedan: Jamforbild; className?: string }): ReactNode;
```

Medan köpet laddar är knappen inte `disabled`, eftersom den då tappar fokus. `Knapp` stoppar trycket själv. Krysset är låst och visas kryssat.

## 4. Prov

Inget prov flyttas: casinos reglage har inget prov, och games prov av köpflödet gäller köpet, inte rutan. Nya fall:

| Prov | Faller om |
|---|---|
| `reglagelage`: ett värde under, över och mellan stegen | Gränsen eller avrundningen tas bort |
| `reglagelage`: steg 0,1 ger 0,3, inte 0,30000000000000004 | Talet inte rundas till stegets decimaler |
| `reglagelage`: högsta värdet när `max` inte ligger på ett steg | `max` släpps igenom, fast webbläsaren stannar före |
| `reglagelage`: `max` lika med `min`, steg 0 och NaN | En andel blir NaN |
| `koplage`: låst utan ja, öppen med ja | Knappen går att trycka på utan kryss |
| `koplage`: ett ja faller när pris, tak, mottagare eller jatext ändras, ett fall var | Fältet saknas i `avtryck` |
| `koplage`: `last`, `avstangt` och ett oläsbart tal låser trots ja | Ett av villkoren tas bort |
| `koplage`: medan det laddar är knappen inte `disabled` men krysset låst | Fokus tappas |
| `prisruta.tsx` läser `koplage` och ger `knappLast` till knappens `disabled` (källtexten, som i `ord.test.ts`) | Ritningen kopplas loss från räkningen |
| `usd`: hela, delar, noll, tusental och oläsbart | Formatet ändras |

Mappens prov av ord, färger och klassnamn läser alla `.tsx` och gäller de nya filerna av sig själva. `Jamfor` har ingen räkning och prövas bara med typer och skärmbild. Piltangenterna och det nya ja:et efter ett köp prövas för hand på den tillfälliga sidan, och utfallet skrivs i kvittot.

## 5. Beroenden och gränser

Inga nya beroenden. `granser.json` och `package.json` ändras inte.

**Till ledaren**

- Delade filer som ändras: `index.ts`, `stil.css`, `LAS-MIG.md` och `belopp.ts`. Varje ändrad rad skrivs i kvittot.
- Ingen sida i visningen samlar utseendets delar. Vill ägaren kunna klicka på dem före 6.4-5 är det en egen liten sida med rad i webbens `sidor.ts`.
- Uppdraget nämner Reglage för handens storlek. Förplanen har tre val där, och den har följts.

## 6. Delarna

En del, `delarna`: alla filer ovan. Ordningen är lägesfilerna med prov, sedan ritningen, sedan `index.ts` och `LAS-MIG.md`, sist skärmbilderna. `npm run bygg` körs en gång, i hopsättningen: webbens bygge prövar att utseendets klasser kom med.
