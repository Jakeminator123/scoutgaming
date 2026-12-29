# 5.0 PR 6a: visningen

**Slutsats:** `/visning` blir en klickbar förhandsvisning för telefonen: rollvalet, chefens översikt, *Nytt spel* och studions fem steg. Allt är påhittat och märkt *Exempel*. Tre delar, omkring 1 480 rader med prov (skattat), alltså nära taket på 1 500.

**Kärnan är ägarens klagomål:** det gick inte att förstå hur bakgrund, bord, dealer och bolag hängde ihop. Visningen har en enda regel, och varje sida följer den:

| Var | Vem | Gör | Ser aldrig |
|---|---|---|---|
| Steg 4, Grå studio | Utvecklaren | Sätter ihop dealer, bord och bakgrund till en **scen** med namn och bild. **Bara här** väljs delarna var för sig | – |
| Steg 5, Lägg ut | Utvecklaren | Bockar i bolag. Scout är förvalt, resten är ifyllt. En knapp: *Lägg ut* | Listor över vad ett bolag får använda |
| Nytt spel | Bolaget | Väljer en scen på bilden. Namn, språk och gräns är ifyllda. En knapp: *Publicera* | Val av bord, bakgrund eller dealer. Versioner, id:n, filnamn, rörelseschema, valuta |

## 1. Innehåll

| Fil i `visning/utseende/` | Vad | Rader (skattat) |
|---|---|---:|
| `nyckeltal.tsx` | Stort tal, 36 till 48 px, med ett ord under. Ett tal bryts aldrig | 30 |
| `segment.tsx` | Ett val av två till fyra. Vanliga radioknappar, så piltangenterna fungerar utan skript | 50 |
| `stegrad.tsx` | Numrerade steg i namngivna avdelningar. Ryms i 320 px | 55 |
| `bildkort.tsx` | `Bildkort`: bild, läget i hörnet, namn, en knapp. `Bildval`: samma kort som går att välja | 85 |
| `skal.tsx`, `ikoner.ts`, `index.ts`, `stil.css`, `ordlista.ts` | Menyval som *Kommer*. Sju ikoner. Det valda syns med tvingade färger. Ordet *version* fälls | 30 |
| `LAS-MIG.md`, `prov/ordlista.test.ts` | Raderna för det nya, ett fall | 25 |

| Fil i `ytor/webb/` | Vad | Rader (skattat) |
|---|---|---:|
| `delar/scenbild.tsx` | Scenen som SVG: rum, bord och en dealer som siluett utan ansiktsdrag. Tre bakgrunder, tre bordsfärger | 115 |
| `texter/visning/exempel.ts` | Alla påhittade scener, bolag, spel och tal | 45 |
| `texter/visning/{start,roll,chef,nytt-spel,studio}.ts` | Orden, en fil per sida | 150 |
| `app/visning/layout.tsx` | Bandet *Exempel. Alla namn och tal är påhittade, och inget sparas*, på varje sida | 20 |
| `app/visning/page.tsx`, `roll/page.tsx` | Start med fyra rader och en knapp. Två stora val: Chef och Utvecklare | 65 |
| `app/visning/chef/` `page.tsx`, `spelkort.tsx`, `summa.ts` | Fyra stora tal, *Väntar på dig*, spelen med bild och *Pausa* eller *Öppna*, en rad per bolag | 90 |
| `app/visning/nytt-spel/page.tsx`, `formular.tsx`, `spelval.ts` | Scen, namn, språk, gräns, *Så ser det ut i lobbyn*, *Publicera* och beskedet efteråt | 150 |
| `app/visning/studio/page.tsx`, `[steg]/page.tsx`, `steg.ts` | De två avdelningarna med sina steg, och en sida per steg | 90 |
| `app/visning/studio/` `input.tsx`, `docka.tsx` | Tre sätt att lämna underlag. Godkänn ansikte, händer och ögon, eller ta emot en färdig docka | 75 |
| `app/visning/studio/` `karta.tsx`, `karta.ts` | Kartan, se nedan | 160 |
| `app/visning/studio/` `gra-studio.tsx`, `lagg-ut.tsx` | Delarna blir en scen, scenen läggs ut | 110 |
| Prov, avsnitt 4 | | 120 |
| `app/page.tsx`, `texter/spelare/entre.ts`, `LAS-MIG.md` | Länk från entrén: *Titta på förhandsvisningen* | 15 |

**Regler för byggarna**

- Telefonen först: 390 px, sedan 320 px och dator. Högst en fylld knapp per vy. Tryckyta minst 44 px. Alla ord ligger i `texter/visning/`.
- Ingen död knapp. Det som inte går att trycka på är märkt *Kommer*.
- **Chefen:** talen är hela kronor utan decimaler, med ordet under: *Insats*, *Utbetalning*, *Resultat*, *Rundor*. Raden *Allt spel är med demokrediter. Senaste 7 dagarna* står över dem. Inget periodval.
- **Studions meny** är stegraden: *Skapa dealer* (1 Input, 2 Docka) och *Studion* (3 Rörelser, 4 Grå studio, 5 Lägg ut). Varje steg har rubrik, en mening, sitt innehåll och en fylld knapp till nästa steg.
- **Kartan (steg 3):** stadier överst med hur många som finns. Under *Giv* ett rutnät med plats 1 till 7 och dealern mot kort, där kolumnerna ryms i 320 px. Finns är ljust, saknas är ihåligt, valt är lime. Högerrutan ligger under rutnätet på telefon och visar klippkortets namn, var handen börjar och slutar, förval och varianter, och raden `GIV A2M-P2H1C1-A2M`, som ägaren själv har bett om. Alla antal räknas ur exemplet, och *Exempel. Listan över klipp är inte bestämd* står vid summan. Talen 72, 87, 124, 183 och 215 skrivs aldrig.
- **Steg 4 till 5:** valet följer med i adressen (`?bakgrund=…&bord=…`), så att ägaren ser sin egen scen i steg 5. Ett okänt värde ger den första scenen.
- Namnen är *Dealer A*, *Bolag A* och så vidare. Scenerna heter efter rummet. Inga bilder, namn eller filmer ur casino.

**Lämnas till senare**

| Vad | Till |
|---|---|
| Tabell, Mätare, Flikar, Av och på. Förplanen lägger dem här, men visningen använder dem inte, och de ryms inte | PR 6b, eller den PR som först behöver dem |
| Dialog, rullista, kvitto | PR 6b |
| Rapport, Team, Bolag och Konton (*Kommer* i menyn). Sko och slask i steg 4. Att spela, beställa och justera klipp | 5.3 och 5.1 |
| Ordlista per yta | PR 4 |

**Går det mot 1 500 rader** blir delen `studio` en egen PR direkt efter. Inget annat i leveransen läser den; startsidans rad och kortet *Utvecklare* säger då *Kommer*.

## 2. Det ägaren ser

`npm ci`, sedan `npm run dev --workspace @scout/ytor-webb -- --port 4400`, och öppna `http://localhost:4400/visning`. Som byggd sida: `npm run bygg --workspace @scout/ytor-webb`, sedan `npm exec --workspace @scout/ytor-webb -- next start --port 4400` (provat med dagens entré). Den vägen är bäst för en telefon på samma nät. Efter merge ligger sidan på webben, på samma adress.

| Sida | Går att trycka på |
|---|---|
| `/visning` | *Börja*, eller direkt till en av de fyra delarna |
| `/visning/roll` | Chef eller Utvecklare |
| `/visning/chef` | Pausa och öppna ett spel. Till studion |
| `/visning/nytt-spel` | Byt scen, namn, språk och gräns. Kortet ändras direkt. *Publicera* visar det färdiga spelet |
| `/visning/studio`, och `1-input`, `2-docka`, `3-rorelser`, `4-gra-studio`, `5-lagg-ut` under den | Hela vägen från underlag till utlagt spel |

Två frågor ställs när leveransen är inne: *Är det här snyggt nog?* och *Vad är fulast?* De ställs av ledaren, inte på sidan.

## 3. Dörrar

Nytt i `.` hos `@scout/visning-utseende`. Inga nya dörrar i `exports`.

```ts
export function Nyckeltal(p: { tal: string; ord: string; className?: string });
export type Segmentval<T extends string> = { varde: T; namn: string; rad?: string };
export function Segment<T extends string>(p: { etikett: string; val: readonly Segmentval<T>[]; valt: T; onByt: (varde: T) => void });
export type Avdelning = { namn: string; steg: readonly { nr: number; namn: string; href: string }[] };
export function Stegrad(p: { namn: string; avdelningar: readonly Avdelning[]; aktuellt?: number });
export function Bildkort(p: { bild: ReactNode; rubrik: string; rad?: string; lage?: { ord: string; ton: Ton }; atgard?: ReactNode });
export function Bildval(p: { bild: ReactNode; rubrik: string; rad?: string; grupp: string; vald: boolean; onVal: () => void }); // radioknapp
export type Menyval = { namn: string; href: string; aktuell?: boolean; kommer?: boolean };                                   // kommer är nytt
// ./ikoner: Chefsikon, Utvecklarikon, Skanna, Film, Bilder, Bock, Hammare
```

Inne i webben. Stryks med visningen, utom `Scenbild`, som kan leva kvar som reservbild:

```ts
// delar/scenbild.tsx
export type Bakgrund = 'gron' | 'salong' | 'studio';
export type Bordsfarg = 'gront' | 'blatt' | 'vinrott';
export function Scenbild(p: { bakgrund: Bakgrund; bord: Bordsfarg; namn?: string; className?: string });
// texter/visning/exempel.ts   Typerna Bakgrund och Bordsfarg läses med import type.
export type Exempelscen = { id: string; namn: string; dealer: string; bakgrund: Bakgrund; bord: Bordsfarg };
export type Exempelspel = { id: string; namn: string; scen: string; bolag: string; oppet: boolean; rundor: number };
export type Exempelbolag = { id: string; namn: string; insats: number; utbetalning: number; rundor: number }; // hela kronor
export const exempel: { scener: readonly [Exempelscen, ...Exempelscen[]]; spel: readonly Exempelspel[]; bolag: readonly [Exempelbolag, ...Exempelbolag[]] };
// app/visning/chef/summa.ts
export function summa(bolag: readonly Exempelbolag[]): { insats: number; utbetalning: number; resultat: number; rundor: number };
// app/visning/nytt-spel/spelval.ts   Bolagets hela val: fyra saker.
export type Spelval = { scen: string; namn: string; sprak: 'sv' | 'en'; grans: 'lag' | 'mellan' | 'hog' };
export function forval(scener: readonly [Exempelscen, ...Exempelscen[]]): Spelval;
export function bytScen(val: Spelval, till: Exempelscen, scener: readonly Exempelscen[]): Spelval; // namnet följer med tills man har skrivit ett eget
export function namnfel(namn: string): 'saknas' | null;
// app/visning/studio/steg.ts och karta.ts
export const STEG: readonly { id: string; nr: 1 | 2 | 3 | 4 | 5; avdelning: 'skapa-dealer' | 'studion' }[];
export function scenUrAdress(fraga: URLSearchParams): { bakgrund: Bakgrund; bord: Bordsfarg };
export type Klippkort = { stadium: string; plats: number | 'dealer' | null; kort: number | null; finns: boolean; varianter: number };
export function summera(kort: readonly Klippkort[]): { stadium: string; finns: number; av: number }[];
export function klipprad(kort: Klippkort): string;
```

## 4. Prov

Inga prov flyttas ur de gamla repona: visningen har ingen riktig logik. Portalens fall följer med de riktiga sidorna i 5.3.

| Nytt prov | Fall | Fäller |
|---|---:|---|
| `app/visning/nytt-spel/prov/spelval.test.ts` | 4 | Något förval är tomt. Namnet följer inte med scenen, eller ett eget namn skrivs över. Tomt namn går igenom. Valet får ett femte fält |
| `app/visning/studio/prov/karta.test.ts` | 3 | Summan stämmer inte med rutorna. Ett hål saknas i rutnätet. Raden blir fel för spelare och dealer |
| `app/visning/studio/prov/steg.test.ts` | 2 | Fel steg i fel avdelning. Ett okänt värde i adressen följer med |
| `app/visning/chef/prov/summa.test.ts` | 2 | Resultatet är inte insats minus utbetalning, också när det är minus. Summan stämmer inte med bolagens rader |
| `app/visning/prov/exempel.test.ts` | 3 | Ett bolags rundor är inte summan av dess spel. Ett spel pekar på en scen eller ett bolag som inte finns. En dealer eller ett bolag heter något annat än *Dealer A*, *Bolag A* eller *Scout* |
| `app/visning/prov/visning.test.ts` | 2 | En fil i visningen läser `grund`, anropar nätet eller sparar i webbläsaren. Bandet *Exempel* saknas i layouten |
| `ordlista.test.ts` i utseendet | 1 | *version* och *scenversionen* går igenom |

`ytor/webb/prov/texter.test.ts` läser redan alla nya textfiler, och `byggd-css.ts` de nya klasserna. Slutkontrollen klickar hela vägen i 390 och 320 px och på dator, med tom konsol, tangentbord, 200 procent text och tvingade färger. `npm run kontroll` och `npm run bygg` ska vara gröna.

## 5. Beroenden, gränser och till ledaren

- **Beroenden:** inga nya. `package-lock.json` och `granser.json` ändras inte. Ikonerna finns i `lucide-react` 1.96.0 (kontrollerat).

**Till ledaren**

1. Scenregeln överst bör gälla också när de riktiga sidorna byggs. Förplan 5.3 har i dag en egen lista på bolagets sida hos chefen, *Scenerna bolaget får använda*. Med steg 5 behövs den bara för att ta bort en scen. Säger ägaren ja till visningen: skriv in det i 5.3 PR 2 och 3a.
2. En merge gör `/visning` öppen för alla som har adressen, med länk från entrén. Den är stängd för sökmotorer och har inga riktiga uppgifter.
3. `visning` ska in i `UPPTAGNA` i etapp 4 steg 4, som redan beställt.
4. *version* läggs i den gemensamma ordlistan. Behöver studion ordet får den det i PR 4, när listan får ett argument för ytan.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `grund` | `visning/utseende/`, `ytor/webb/delar/scenbild.tsx`, `ytor/webb/texter/visning/exempel.ts`, `ytor/webb/app/visning/prov/exempel.test.ts` | Inget. **Skriver först av allt** signaturerna i avsnitt 3 och `exempel.ts`, med enkla bilder. Gör sedan bilderna och komponenterna fina |
| `sidor` | `ytor/webb/app/visning/`: `layout.tsx`, `page.tsx`, `roll/`, `chef/`, `nytt-spel/`, `prov/visning.test.ts`. `ytor/webb/texter/visning/`: `start.ts`, `roll.ts`, `chef.ts`, `nytt-spel.ts`. `ytor/webb/`: `app/page.tsx`, `texter/spelare/entre.ts`, `LAS-MIG.md` | Läser `grund`s dörr. Börjar med texterna, `layout.tsx` och `spelval.ts` |
| `studio` | `ytor/webb/app/visning/studio/`, `ytor/webb/texter/visning/studio.ts` | Läser `grund`s dörr. Börjar med `steg.ts` och `karta.ts` |

Ändras en signatur skriver delen det i sitt kvitto. Ingen kör `npm install`.
