# 6.4-1, del 2: *Rörelserna görs klara* på dealerns kort

**Slutsats:** omkring 1 100 rader med prov (skattat; förplanen säger 700 för hela raden) i tre delar som byggs samtidigt. Steg 2 får kortet *Rörelserna* med förlopp, *Gör om* och *Avbryt*, och studion får rutten `POST api/dealrar/[id]/gor-klara`. Ingen databasfil, ingen ny sida, inget nytt beroende, ingen ändring i `granser.json` och inget i molnet.

## 1. Innehåll

| Fil | Gör | Del |
|---|---|---|
| `ytor/studio/dockrutter.ts`, sist | `Gorklarsvar`. **Skrivs först av allt** | A |
| `ytor/studio/gor-klara.ts` (ny, bara servern) | `lasListan` och `koaRorelserna`. Rutten anropar den nu, godkännandet i 6.3-4 sedan | A |
| `ytor/studio/app/api/dealrar/[id]/gor-klara/route.ts`, `rutt.ts` (nya) | Rutten, med tom kropp | A |
| `prov/klick/startat/studion/provlistan.ts`, `gor-klara.ts` (nya), `uppladdningen.test.ts`, sist | En påhittad lista med tre rörelser, och ruttens fall | A |
| `ytor/studio/delar/jobbrad.tsx`, `jobblage.ts`, `texter/jobb.ts`, `delar/prov/jobblage.test.ts` | Tre valfria tillägg i `Jobbrad`, se avsnitt 3. Dagens tre användare är orörda | B |
| `ytor/studio/app/(skapa-dealer)/2-docka/rorelserna.tsx`, `rorelselaget.ts` (nya) | Kortet, och dess regler och fråga utan React | B |
| `2-docka/page.tsx`, `2-docka/prov/sidan.test.ts`, `2-docka/prov/rorelserna.test.ts` (ny), `texter/rorelserna.ts` (ny), `ytor/studio/LAS-MIG.md` | Läsningen, orden och proven | B |
| `prov/klick/startat/studion/rorelserna.ts` (ny), `studion.test.ts` | Klickfallet | C |
| `prov/klick/start.ts`, `start.test.ts`, `startprogram/flaggor.ts`, `dealerworker.ts`, `dealerworker.test.ts`, `prov/klick/LAS-MIG.md` | Flaggan `--paket <mapp>`, och fallets rad i tidstabellen | C |

**Avgöranden**

1. **Dealerns kort är den valda dockan på steg 2.** Första sidan visar bara scener, och steg 3 och 4 visar den gemensamma dockan, så de är orörda. Biblioteket (6.7-10) kan använda samma komponent sedan.
2. **Jobbet startar av sig självt när dockan godkänns.** Förplanen säger inte när. Före godkännandet kan ägaren ändå nej till dockan, och efter det finns inget skäl att vänta. Godkännandets rutt byggs i 6.3-4, så kopplingen är en rad där (avsnitt 7). Tills dess, och för en docka som redan är godkänd, finns knappen *Gör klara rörelserna*.
3. **Knappen kräver inte att dockan är godkänd,** bara det som jobbet kräver (`kanGoras`). Det kostar inget, och annars gick kortet inte att prova före 6.3-4.
4. ***Gör om* räknar det som saknas eller har ändrats,** inte allt. **Avvikelse** från ordern, *alla rörelser igen*: jobbet jämför varje rad, och samma docka och rörelse ger alltid samma fil. Att räkna om resten hade tagit minuter utan skillnad. Kortet säger det under knappen, och när inget saknas också att allt blir som förut om inget har ändrats. En riktig omräkning av allt kräver ett val i jobbet, och det beslutar ledaren.
5. **Alla tal kommer från servern.** Förloppet är jobbets framsteg, och *12 av 74 rörelser är klara* läses ur de sparade raderna. Är jobbet slut läses sidan om. *Alla är klara* sägs bara när inget saknas, aldrig för att ett jobb heter klart.
6. **Förloppet läses upp vid varje fjärdedel.** Mätaren och talet ligger utanför `aria-live`, som i uppladdningen.
7. **Ingen rad i journalen:** jobbet bär kontot som startade och kontot som avbröt, som för en tagning.

**Lämnas:** en rörelse i taget (6.4-2), godkännandet (6.3-4), kort i biblioteket (6.7-10), publika kopior för *Lägg ut* (avsnitt 7), och läget i listan till höger på steg 2.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --paket <mappen med det uppackade rörelsepaketet> --port 4900`. Logga in som Scout och öppna `/studio/1-input`, *Ta emot en docka*, svara *Nej* på om en verklig person syns, och gå till steg 2. Utan `--paket` blir jobbet *Gick inte*, med skälet.

| Läge | Kortet *Rörelserna* säger | Knappar |
|---|---|---|
| Inte gjorda | *0 av 74 rörelser är klara.* | *Gör klara rörelserna* |
| I kön, pågår | *Rörelserna görs klara*, *Väntar* eller *Pågår*, mätare och *12 av 74* | *Avbryt* |
| Klart | *Alla 74 rörelser är klara.* | *Gör om* |
| Klart, men några gick inte | *72 av 74 rörelser är klara. 2 saknas.* | *Gör om* |
| Klart, men några äldre gick inte att göra om | *Alla 74 rörelser är klara. 3 gick inte att göra om, så de gamla finns kvar.* Ingen grön bock | *Gör om* |
| Avbrutet | *Avbrutet*, och *12 av 74 rörelser är klara.* | *Försök igen* |
| *Gör om* avbrutet när inget saknas | *Alla 74 rörelser är klara.*, som före trycket | *Gör om* |
| Misslyckat | *Gick inte*, skälet i ord, och hur många som är klara. Skälet säger om det gällde alla eller bara dem som saknas | *Försök igen* |
| *Gör om* misslyckat när inget saknas | *Alla 74 rörelser är klara. Det gick inte att göra om alla.*, *Gick inte*, och skälet. Ingen grön bock | *Försök igen* |
| Går inte att göra här (standarddealern, underkänd) | Hur många som är klara, och *Rörelserna går inte att göra om för den här dockan.* | Inga |
| Ingen version än | Inget kort | – |

Skärmbilder i 1280 och 390 punkter: pågår, klart, avbrutet, misslyckat.

## 3. Dörrar

```ts
// ytor/studio/dockrutter.ts
/** Svaret från POST /studio/api/dealrar/[id]/gor-klara, med kroppen {}. Två tryck ger samma jobb. */
export type Gorklarsvar = { jobb: { id: string } };

// ytor/studio/gor-klara.ts (bara servern)
export const lasListan: (db: Las) => ReturnType<typeof lasListansRorelser>;       // standard-1, samma som jobbet och Lägg ut
export type Koutfall = { utfall: 'koat'; jobb: { id: string } } | { utfall: 'gar_inte' | 'pagar_redan' | 'avbryts' };
/** Alla rörelser för dockans senaste version. Kräver grinden och personens ja. Låsen: person, dealer delat. Kontot läser rutten om sist. */
export function koaRorelserna(tx: Tx, val: { dealerId: string; kontoId: string; nu: Date }): Promise<Koutfall>;

// ytor/studio/delar/jobbrad.tsx, tre valfria fält
mataren?: (framsteg: Framsteg) => { klara: number; alla: number; rad: string } | null;
onSlut?: () => void;                                   // en gång, när jobbet slutar hur som helst medan raden syns
felord?: Partial<Record<Felkod, string>>;              // sidans egna ord för en felkod

// 2-docka/rorelselaget.ts
export type Rorelselaget = { dealer: string; klara: number; alla: number; kanGoras: boolean; jobb: Jobbuppgift | null };
export type Kortet = { rad: string; klart: boolean; jobb: Jobbuppgift | null; knapp: 'gor' | 'om' | null; omRad: string; underlag: string };
export function kortet(laget: Rorelselaget): Kortet;   // jobb är null när det sista jobbet gick bra
export function gorKlara(dealer: string, hamta?: typeof fetch): Promise<{ lage: 'klar' } | { lage: 'fel'; fel: Rorelsefel }>;

// prov/klick/startat/studion/provlistan.ts
laggInProvlistan(studio: Databaspool): Promise<readonly { id: string; version: number }[]>
/** En docka med version och tung fil i registret, och de första `klara` rörelserna sparade. Inget i lagret. */
laggInProvdealer(studio: Databaspool, val: { namn: string; klara: number; personId?: string }): Promise<{ id: string; version: number }>
```

Ruttens nej: fel kropp `ogiltigt` 422. Okänd dealer, filmdealer, ur bruk, person som raderas och docka utan version ger samma `saknas` 404. Stängd grind `nekad` 403, inget ja `samtycke_saknas` 409, `gar_inte` blir `inaktuell` 409, och `pagar_redan` och `avbryts` 409. Grinden prövas på `medPerson` före låsen, versionen läses efter dem. Inget svar bär ett namn.

## 4. Prov

**Ur de gamla repona: 0 fall.** Förplanen har inget prov att flytta för raden.

| Var | Nya fall | Antal | Del |
|---|---|---:|---|
| `uppladdningen.test.ts` med `gor-klara.ts` | Varje konto utan rätten, också bolagets, får samma nej för en känd och en okänd dealer, och inget ändras. Två tryck samtidigt ger ett jobb, ett tryck under avbrottet nekas, och efter slutet blir det ett nytt. Person: stängd grind, inget ja, raderas, och sedan ja med personen på jobbet. Det som inte går: underkänd, utan tung fil, filmdealer, tom lista | 4 | A |
| `2-docka/prov/rorelserna.test.ts`, genom `prov/rita.ts` | Varje rad i tabellen ovan, ritad. Ett klart jobb där något saknas säger aldrig *alla*. Den gröna bocken står bara när inget saknas och inget gick fel. Rutan som läses upp finns också medan jobbet går. Två tryck ger en fråga. Ett tappat svar och varje felkod får sin mening | 6 | B |
| `delar/prov/jobblage.test.ts` | Fjärdedelarna, egna felord, och att mätaren ligger utanför `aria-live` | 2 | B |
| `start.test.ts`, `startprogram/dealerworker.test.ts` | `--paket` når dealerworkerns miljö, och bara den | 2 | C |
| `studion.test.ts` med `rorelserna.ts` | Klickfallet, högst 10 sekunder | 1 | C |

**Klickfallet,** med bara tangentbordet: ett påhittat jobb om tre rörelser läggs in som hämtat i samma transaktion, så att den riktiga dealerworkern aldrig tar det. Förloppet går från 1 till 2 av 3, i 1280 och 390 punkter utan rullning i sidled. *Avbryt* når databasen, provet avslutar jobbet, och kortet säger *Avbrutet* och hur många som är klara, också efter en omladdning. Två tryck på *Försök igen* ger en fråga och ett nytt jobb. 3D-koden hålls inne, som i `lagg-ut.ts`.

**Var det ryms:** `klick-studion-1` summerar till 187,4 av 200 och `klick-studion-2` till 187,5. Fallet får 10 i det första. Går `klick-studion-3` in före, flyttas det till `dealern.test.ts`, som har omkring 50 i luft.

## 5. Beroenden och gränser

Inga ändringar. `ytor/studio` och `prov/klick` har redan alla paketen i `package.json`, och `ytor` får läsa `innehall` och `grund/jobb`. `innehall/dockor` och `tjanster/dealerworker` rörs inte.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: rutten** (behörighet, omkring 400 rader) | `dockrutter.ts`, `gor-klara.ts`, rutten, `provlistan.ts`, ruttens prov | Inget. Skriver typerna, signaturerna och `provlistan.ts` först av allt |
| **B: kortet** (omkring 450 rader) | `ytor/studio` i övrigt | `Gorklarsvar` och `lasListan` ur A |
| **C: klicket och flaggan** (omkring 250 rader) | `prov/klick` i övrigt | Flaggan direkt. Klickfallet skrivs mot orden i avsnitt 2 och `provlistan.ts`, och körs när A och B är klara |

## 7. Till ledaren

1. **Raden i 6.3-4:s rutt `dockor/[id]/granska`,** efter `godkannGranskad` och före `lasOmAktor`: `await koaRorelserna(tx, { dealerId: id, kontoId: aktor.kontoId, nu });`. Ett utfall som inte är `koat` ska inte fälla godkännandet: då visar kortet knappen. Utan raden startar inget av sig självt.
2. **En egen docka kan fortfarande inte läggas ut.** De gjorda rörelserna är privata, *Lägg ut* kräver publika filer, och ingen plan säger vem som gör kopiorna. Steg 4 och 5 väljer inte heller en egen docka än.
3. **I produktionen** kräver jobbet rörelsernas filer i det privata lagret och listan i databasen. Saknas de blir det *Gick inte*. Uppladdningen kräver ägarens ja.
4. **Delade filer:** `jobbrad.tsx`, `jobblage.ts`, `texter/jobb.ts`, `2-docka/page.tsx`, `uppladdningen.test.ts`, `studion.test.ts`, `start.ts`, `flaggor.ts` och `prov/klick/LAS-MIG.md`. Allt nytt ligger sist i sin lista.
5. **Går 6.3-4 in först** har varje ny docka fem rörelser klara från början, så kortet börjar på *5 av 74*.
