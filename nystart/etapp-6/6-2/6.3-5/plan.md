# 6.3-5: ny filmdealer utan docka

**Slutsats:** omkring 600 rader med prov (skattat; förplanen sade 450) i två delar som byggs samtidigt. Utvecklaren skriver ett namn i steg 1 och får en dealer av slaget film, som sedan går att välja under *Film* i steg 4. Ingen databasfil, ingen ny rättighet, inget yttre beroende, inget i molnet.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `ytor/studio/dealerrutter.ts` (ny) | Kontraktet mellan rutten och webbläsaren, avsnitt 3. **Skrivs först av allt** | 12 | A |
| `ytor/studio/app/api/dealrar/`: `indata.ts`, `route.ts`, `rutt.ts` (nya) | `POST dealrar` | 50 | A |
| `innehall/dockor/format.ts`, `lagring.ts`, `LAS-MIG.md` | Typen `Filmdealer` och `lasFilmdealrar`. `skapaDealer` nekar en persons namn, avgörande 10 | 50 | A |
| `grund/bolag/typer.ts`, `journal.ts`, `ytor/webb/texter/chef/journal.ts` | Journalordet `dealer.created`, en rad i varje | 3 | A |
| `ytor/studio/package.json`, låsfilen | `@scout/innehall-dockor` | 2 | A |
| `ytor/studio/app/(skapa-dealer)/1-input/filmdealer.tsx` (ny) | Knappen, rutan med namnet, och raden med vägen till steg 4 | 95 | B |
| `1-input/dealerforsok.ts` (ny) | Försöket att skicka, utan React | 35 | B |
| `1-input/ny-dealer.tsx` | `null` byts mot rutan på raden `filmdealer`. `page.tsx` rörs inte | 2 | B |
| `4-gra-studio/page.tsx`, `valj.tsx`, `ytor/studio/utbud.ts`, `valen.ts` | Filmdealrarna läses och går att välja under *Film* | 40 | B |
| `ytor/studio/texter/personer.ts`, `gra-studio.ts`, `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Orden och beskrivningarna | 45 | B |
| Prov | Avsnitt 4 | 290 | A, B |

**Avgöranden**

1. **Väljaren byggs här, i steg 4.** I dag läser ingen sida en dealer ur databasen: *Film* i steg 4 är bara egna klipp från datorn (läst). Utan en lista hade ägaren inte kunnat se sin dealer någonstans. Den syns när minst en filmdealer finns, har *Ingen, bara egna klipp* överst, och rutan för egna klipp ligger kvar under den.
2. **Valet står i adressen som dealerns id,** `?dealer=<id>`, aldrig namnet. En dealer som är borta ger samma svar som ett okänt id: förvalet, och raden om det.
3. **Listan har bara det som går att välja:** slaget film, inte tagen ur bruk, och ingen person eller en aktiv person. Den nyaste först.
4. **En tom karta är inga rader.** Inget skapas i `clip_cards` eller `clip_choices`. Provet läser kartan och ser att den är tom.
5. **Ett försök har ett id,** som för personer: ett per namn, samma id igen när svaret tappas, ett nytt efter ett ja. Två dealrar får heta lika.
6. **Samma id igen ger samma dealer och ingen ny rad i journalen.** Den sparar inte heller ett annat namn: `skapaDealer` svarar `fanns`. Är id:t en dockas blir svaret `inaktuell`.
7. **Kroppen säger `slag: 'film'`.** Allt annat nekas. 6.3-3 lägger till dockan, som kräver sin fil och sina kontroller.
8. **Ordning i transaktionen:** dealern, sedan kontot (`lasOmAktor`), sedan journalen, som i `PUT klippval`.
9. **Namnet rensas med `renatNamn`,** samma regel som för personer: 1 till 120 tecken och inga osynliga. Det står i databasen och på studions sidor, aldrig i ett svar, ett fel, journalen eller en adress. Fältet har inget `name`.
10. **Texten vid fältet:** *Namnet syns för spelarna. Skriv inte en verklig persons namn.* Raderingen tömmer `dealers.label` bara för personens egna dealrar, och den här är ingens. Därför nekar `skapaDealer` också en ny dealer med samma namn som en person som inte är raderad, vare sig bokstäverna är stora eller små: `personens_namn`, med meningen *En person i listan heter så. Skriv ett annat namn.* Kolumnen står redan i raderingens lista, och ingen ny kolumn med fri text tillkommer.

**Avvikelser**

- Steg 4 står inte bland ledarens filer för leveransen. Inget annat led skriver där, och ändringen är omkring 40 rader. Ska den bort flyttas väljaren till 6.5-1, och då syns dealern bara på raden i steg 1.
- `dealer.created` är ett nytt ord. `dealer.received` betyder att en docka togs emot, och en rad i journalen går aldrig att rätta.

**Lämnas:** frågan om en verklig person och filmen (6.5-1), *Knyt till en person* (6.3-3), byta namn på, ta ur listan och radera en dealer (6.7-10), dealerns egna klipp i steg 4 (6.2-1), varningen om spelens adresser (6.1-1).

## 2. Det ägaren kan se

`node prov/klick/start.ts --port 4850`, logga in med Scouts konto som skrivs ut, och öppna `http://localhost:4850/studio/1-input`.

1. Under *Ny dealer*, på raden *Filmdealer*: tryck *Ny filmdealer*, skriv ett påhittat namn och *Spara*.
2. Raden säger att dealern är sparad och inte har några klipp än. Tryck *Visa i Grå studio*.
3. Steg 4 öppnas med *Film* valt och namnet i listan *Filmdealer*. En omladdning visar samma val.

Allt går med bara tangentbordet, och på 390 punkter. Allt försvinner när programmet stoppas.

## 3. Dörrar

```ts
// ytor/studio/dealerrutter.ts (ny, ren, läses också av webbläsaren)
/** POST /studio/api/dealrar. Webbläsaren gör id:t, ett uuid i gemener. Samma fråga igen ger samma dealer. */
export type Nydealerfraga = { id: string; namn: string; slag: 'film' };
export type Dealersvar = { dealer: { id: string } };              // aldrig namnet

// @scout/innehall-dockor/format (utökas)
export type Filmdealer = { readonly id: string; readonly namn: string };
// @scout/innehall-dockor/lagring (utökas). Läser bara. Rollen studio
export function lasFilmdealrar(db: Las): Promise<readonly Filmdealer[]>;

// ytor/studio/utbud.ts (ändras)
export type Utbud = { /* oförändrat, och */ readonly filmdealrar: readonly Filmdealer[] };
export function byggUtbud(rumsbilder: string | null, filmdealrar?: readonly Filmdealer[]): Utbud;

// 1-input/dealerforsok.ts (ny)
export type Dealerfel = Extract<Personfel, 'namnet' | 'utloggad' | 'nekad' | 'oklart' | 'gick_inte'> | 'personens_namn';
export type Dealerutfall = { lage: 'klar'; id: string } | { lage: 'fel'; fel: Dealerfel } | { lage: 'pagar' };
export function skapaNyFilmdealer(val?: { hamta?: typeof fetch; nyttId?: () => string }): (skrivet: string) => Promise<Dealerutfall>;
// 1-input/filmdealer.tsx (ny, 'use client')
export function Filmdealer(): ReactNode;
```

| Rutt | Skydd | Svar |
|---|---|---|
| `POST dealrar` | `skyddad()`, scout, utvecklare, `innehall.skriva` | 200 med id:t. 401 `ej_inloggad` för utloggad, spelare och bolagskonto. 403 `nekad` utan rätten. 422 `ogiltigt` för en trasig kropp. 409 `inaktuell` när id:t är en dockas, och 409 `personens_namn` när en person heter så |

`dealerforsok.ts` använder `ettITaget` ur `personforsok.ts` och `posta`, och felens meningar kommer ur `personer.fel`, utom den om en persons namn.

## 4. Prov

**Ur de gamla repona: 0 fall.** Inget av dem har en dealer utan docka. Alla nedan är nya.

| Var | Vad | Fall | Del |
|---|---|---:|---|
| `prov/klick/startat/sidan/uppladdningen.test.ts`, rutten mot en riktig databas | Se nedan | 3 | A |
| `ytor/studio/prov/rutter.test.ts` | Kroppen har exakt tre fält, och namnet kommer ut rensat | 1 | A |
| `tjanster/dealerworker/jobb/dealern.test.ts` | Listan: bara film, nyast först. Tagen ur bruk, och en person som raderas eller är raderad, är inte med. Rollen `webb` nekas | 1 | A |
| `grund/bolag/prov/journal.test.ts` (utökas) | Ordet sist i facit, 48 i stället för 47 | 0 | A |
| `1-input/prov/dealerforsok.test.ts` (ny) | Tappat svar ger samma id, ett ja ger id:t och sedan ett nytt. Två tryck ger en fråga. Varje nej har sin mening, och namnet står i inget av dem | 3 | B |
| `ytor/studio/prov/valen.test.ts` | En dealers id går fram och tillbaka genom adressen. Ett okänt id ger förvalet och raden. Namnet står aldrig i adressen | 1 | B |
| `start.test.ts`, stegen i `filmdealern.ts` (ny) | Vägen i avsnitt 2 med bara tangentbordet: tomt namn, dubbelt Enter ger en fråga, steg 4, omladdning, 390 och 320 punkter, namnet i ingen adress. Väntar på text och val, aldrig på 3D-scenen eller en tid. **Körs av CI** | 1 | B |

De tre fallen mot databasen, med `studio.dealers` i listan över tabeller som jämförs före och efter:

1. Utloggad, spelare, två bolagskonton och en chef får samma nej för ett nytt id, en dealer som finns och en tom kropp, och inget sparas. Utvecklaren får sitt ja på samma fråga.
2. Två samtidiga tryck och ett omförsök ger en dealer och en rad i journalen: film, utkast, ingen person, ingen slug ur namnet, tom karta. Tomt namn, 121 tecken, ett osynligt tecken, `slag: 'docka'`, ett fält för person och ett trasigt id nekas. En dockas id ger `inaktuell`. Namnet står varken i svaren eller i journalen.
3. En persons namn nekas, också med andra stora och små bokstäver och medan personen raderas, och inget sparas. En dealer som fanns före personen ger samma ja igen. Ett namn som bara börjar likadant går bra.

I `start.test.ts` ändras också raden om steg 1 i provet av de fem stegen: två knappar går att trycka på i stället för en, och provet väntar på båda.

**Körs lokalt:** typer, lint, gränser, form, `node verktyg/repo.ts`, `node verktyg/prov.ts` för `ytor/studio` och `innehall/dockor`, och `node --test` på `journal.test.ts`, `dealern.test.ts` och `uppladdningen.test.ts`, en i taget. Stegen i `filmdealern.ts` provas mot startprogrammet från en tillfällig fil utanför repot.

## 5. Beroenden och gränser

- `ytor/studio/package.json`: `@scout/innehall-dockor`, sist. Det är repots eget paket. Studion når bara `./lagring` på servern och `./format` som typ, så `sharp` och 3D-verktygen följer inte med till sidan, men de installeras i studions bygge.
- `granser.json`: ingen ändring. `innehall/dockor` äger `studio.dealers` och får redan läsa `studio.persons`.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: rutten** | `ytor/studio/dealerrutter.ts`, `app/api/dealrar/`, `prov/rutter.test.ts`, `package.json`, låsfilen, `innehall/dockor/`, `grund/bolag/`, `ytor/webb/texter/chef/journal.ts`, `tjanster/dealerworker/jobb/dealern.test.ts`, `prov/klick/startat/sidan/uppladdningen.test.ts` | Inget. Skriver `dealerrutter.ts`, `Filmdealer`, `lasFilmdealrar` och beroendet först av allt |
| **B: sidan** | `ytor/studio/app/(skapa-dealer)/1-input/`, `app/(studion)/4-gra-studio/`, `utbud.ts`, `valen.ts`, `prov/valen.test.ts`, `texter/`, `LAS-MIG.md`, `prov/klick/startat/sidan/filmdealern.ts` och `start.test.ts`, `prov/klick/LAS-MIG.md` | Läser A:s dörrar. Klickar igenom sidan när rutten finns |

## 7. Till ledaren

1. **Delade filer som kan krocka med kartan i steg 3:** `ytor/studio/package.json` och låsfilen (en rad sist), `start.test.ts` (ett fall sist i avsnittet om studion, och raden om steg 1), `LAS-MIG.md` i `ytor/studio` och `prov/klick`.
2. **Journalordet rör två mappar utanför leveransen,** `grund/bolag` och `ytor/webb`, med sammanlagt fem rader räknat med provet. Ska kontraktet gå in före koden kan de gå i en egen PR.
3. **`lasFilmdealrar` är dörren för den som behöver välja en filmdealer,** alltså tagningsplanen och 6.5-1.
4. **Krav på 6.3-3: en person som läggs till efter dealern, med samma namn, stoppas inte.** Då är namnet kvar i dealern när personen är raderad, fast kortet säger att allt är borta. *Knyt till en person* ska nå en sådan dealer, eller så ska rutan före raderingen visa dealrar med samma namn. Bara hela namnet jämförs, så ett namn som bara liknar en persons går igenom.
5. **En dealer går inte att ta bort eller byta namn på i studion** förrän 6.7-10 är inne.
