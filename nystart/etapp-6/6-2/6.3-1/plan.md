# 6.3-1: personer och samtycke

**Slutsats:** omkring 1 150 rader med prov (skattat; förplanen sade 650) i två delar som byggs samtidigt. Steg 1 i studion blir en lista med ett kort per person. Ingen databasfil, inget yttre beroende, inget i molnet. Samtyckestexten är ett utkast, så ingen person kan bli *Klar att använda* än.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `ytor/studio/personrutter.ts` (ny) | Kontraktet mellan rutterna och webbläsaren, avsnitt 3. Ren kod. **Skrivs först av allt** | 25 | A |
| `ytor/studio/app/api/personer/`, `personer/[id]/samtycke/` (`route.ts`, `rutt.ts`), `personer/indata.ts` (nya) | De två rutterna | 130 | A |
| `innehall/personer/lagring.ts`, `LAS-MIG.md` | `lamnaSamtycke` säger också om ja:et är nytt | 10 | A |
| `ytor/studio/app/api/filregler.ts`, `filer/[tillstand]/klar/route.ts` | Personens läge läses med `lasFilensPersonlage`, ur filens id | 20 | A |
| `ytor/studio/app/(skapa-dealer)/1-input/`: `page.tsx`, `personer.tsx`, `personkort.tsx`, `ny-dealer.tsx` | Sidan: korten, *Ny person*, texten med *Samtycket är lämnat*, listan *Ny dealer* | 270 | B |
| Samma mapp: `personlage.ts`, `personforsok.ts` | Ren kod: lägets ord och färg, och försöket att skicka | 120 | B |
| `ytor/studio/delar/posta.ts` (ny), `delar/uppladdning.ts` | `posta` lyfts ut ur uppladdningen, oförändrad, och används av båda | 60 | B |
| `ytor/studio/texter/personer.ts` (ny), `texter/studio.ts` | Orden | 80 | B |
| `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Rutterna, listan, adressen | 25 | B |
| Prov | Avsnitt 4 | 410 | A, B |

**Avgöranden**

1. **Ett försök har ett id.** Webbläsaren gör personens id, ett per namn, och skickar samma id igen när svaret tappas. Ett ändrat namn får ett nytt id. Efter ett ja släpps id:t, så två personer får heta lika.
2. **`lamnaSamtycke` svarar med `ny`.** Utan det ger ett andra tryck en andra rad i journalen.
3. **Textens version skickas bara för att jämföras.** Är den en annan än kodens svarar rutten `inaktuell` (409): personen läste en annan text. Det som sparas är alltid kodens version och kodens sätt, `last-pa-skarmen`. Ändamålet är alltid `bygga-och-visa`. Beviset är `null`.
4. **Samma nej för den som saknar rätten,** vare sig personen finns eller inte. `skyddad()` svarar innan något läses.
5. **Namnet står bara i databasen och på sidan.** Svaren bär bara id:n, och fel är koder. Fältet har inget `name` och knappen är låst tills sidans kod är igång, så namnet kan inte hamna i en adress.
6. **Ett ja mot utkastet sparas men räknas inte.** Kortet står kvar på *Samtycke saknas*, och sidan säger varför. Sidan säger också att bara påhittade namn ska skrivas än, för en person går inte att ta bort här förrän 6.3-2 är inne.
7. **Ingen knapp ångrar något.** Ett kort som raderas, eller är raderat, har inga knappar. Ett raderat visar *Raderad person*.
8. ***Ny dealer* är en lista med fyra rader** i `ny-dealer.tsx`: färdig docka (6.3-3), filmdealer (6.3-5), färdig figur (6.7-1), och bilder, film eller kamera (6.7-4). Raden har `Ruta: null` och visas som *Kommer*. En senare leverans skriver sin egen fil och byter sitt eget `null`, inget annat på sidan.

**Lämnas**

| Vad | Till |
|---|---|
| Ta tillbaka samtycket, *Radera allt* och rutan med följderna | 6.3-2, i `personkort.tsx`, med `raderingsfoljd` och `borjaRadera` |
| Beviset och *Ta emot* (visas låst, med skälet), och personerna i steg 2 | 6.3-3 |
| Ändamålet `leverantor`, på samma rutt | 6.4-5 |
| Godkänd text, med en version utan `utkast-` | Ägaren |
| Förhandsvisningen av steg 1 under `/visning/studio` | Stryks när 6.7-4 är inne |

Blir leveransen över 1 500 rader flyttas listan *Ny dealer* till 6.3-3.

## 2. Det ägaren kan se

`node prov/klick/start.ts --port 4850`, logga in med Scouts konto som skrivs ut, och öppna `http://localhost:4850/studio/1-input`. Tryck *Ny person* och skriv ett påhittat namn. Kortet säger *Samtycke saknas*. Tryck *Läs texten* och sedan *Samtycket är lämnat*. Sidan svarar att ja:et är sparat, men att texten är ett utkast och inte räknas än. *Ta emot* är låst och säger varför. Under *Ny dealer* står fyra rader med *Kommer*. Allt försvinner när programmet stoppas.

## 3. Dörrar

```ts
// ytor/studio/personrutter.ts (ny, ren, läses också av webbläsaren)
/** POST /studio/api/personer. Webbläsaren gör id:t. Samma fråga igen ger samma person. */
export type NyPersonfraga = { id: string; namn: string };
export type Personsvar = { person: { id: string } };              // aldrig namnet
/** POST /studio/api/personer/[id]/samtycke. Texten som stod på skärmen. Den jämförs, den sparas inte. */
export type Samtyckesfraga = { textversion: string };
export type Samtyckessvar = { samtycke: { id: string } };

// innehall/personer/lagring.ts (ändras: ny läggs till)
export function lamnaSamtycke(tx: Tx, val: { /* oförändrat */ }): Promise<{ samtyckeId: string; ny: boolean }>;

// ytor/studio/app/api/filregler.ts (ersätter kravAktivPerson)
export function kravFilensPerson(db: Las, filId: string): Promise<void>; // erasing och erased: saknas

// ytor/studio/delar/posta.ts (ny)
export type Postsvar<T> = { ok: true; data: T } | { ok: false; kod: string | null; tappat: boolean };
export function posta<T>(vag: string, kropp: unknown, las: (data: unknown) => T | null, val: { tid: number; avbrott?: AbortSignal; hamta?: typeof fetch }): Promise<Postsvar<T>>;

// ytor/studio/app/(skapa-dealer)/1-input/ny-dealer.tsx (ny)
export type Satt = { id: 'fardig-docka' | 'filmdealer' | 'fardig-figur' | 'bilder'; Ruta: ComponentType<{ personer: readonly Personkort[] }> | null };
export const SATTEN: readonly Satt[];
```

| Rutt | Skydd | I transaktionen |
|---|---|---|
| `POST personer` | `skyddad()`, scout, utvecklare, `innehall.skriva` | `taPersonlas` delat, `lasOmAktor`, `skapaPerson`, och `person.created` i journalen om personen är ny |
| `POST personer/[id]/samtycke` | Samma | `taPersonlas` ensamt, `lasOmAktor`, `lamnaSamtycke`, och `person.consented` med samtyckets id om ja:et är nytt |

## 4. Prov

**Ur de gamla repona: 0 fall.** Inget av dem har ett samtycke per person. Alla fall nedan är nya.

| Var | Vad | Fall | Del |
|---|---|---:|---|
| `prov/klick/startat/sidan/uppladdningen.test.ts`, mot en riktig databas | Se nedan | 6 | A |
| `ytor/studio/prov/rutter.test.ts` | Raden i `rutt.ts` stämmer med koden, och kropparnas form. Spärren för `person_inputs` tas bort, för databasprovet tar över | 2 | A |
| `innehall/personer/prov/samtycke.test.ts` (utökas) | `ny` är sant första gången och falskt vid dubbelt tryck | 0 | A |
| `1-input/prov/personlage.test.ts`, `personforsok.test.ts` | Varje läge har ord och rätt knappar. Tappat svar ger samma id, ändrat namn ett nytt, två tryck en fråga. Inget fel bär namnet | 6 | B |
| `ytor/studio/prov/texter.test.ts` (utökas) | Samtyckestexten och de nya orden följer ordlistan | 0 | B |
| `prov/klick/startat/sidan/start.test.ts`, stegen i `personerna.ts` (ny) | Vägen i avsnitt 2 med dubbelklick, omladdning och 320 punkters bredd. Under tio sekunder. **Körs av CI** | 1 | B |

Databasprovet går genom rutternas egna filer:

1. Utloggad, spelare, bolagskonto och chef får samma nej för en person som finns och en som inte finns, på båda rutterna. Inget sparas.
2. Dubbla tryck och ett omförsök ger en person, ett samtycke och en rad var i journalen. Samma id med ett annat namn nekas. Fel form nekas.
3. En person som raderas, är raderad eller inte finns får inget nytt samtycke, och hennes id går inte att använda igen.
4. En gammal textversion ger `inaktuell` och sparar inget.
5. Ett ja genom rutten i dag: kortet står kvar på `samtycke-saknas`, och med grinden öppen i provet nekar `filer/tillstand` ändå med `samtycke_saknas`. Namnet finns varken i svaren eller i journalen.
6. En fil utan personens märke, i `person_inputs`: visas först, och när raderingen har börjat ger `GET`, `HEAD` och slutanropet exakt samma svar som ett okänt id.

## 5. Beroenden och gränser

- `ytor/studio/package.json`: `@scout/grund-bolag`, för journalen. Det är repots eget paket. Låsfilen följer med.
- `granser.json`: ingen ändring. Studion får redan läsa `grund`.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: rutterna** | `ytor/studio/personrutter.ts`, `app/api/`, `prov/rutter.test.ts`, `package.json`, låsfilen, `innehall/personer/`, `prov/klick/startat/sidan/uppladdningen.test.ts` | Inget. Skriver `personrutter.ts` först av allt |
| **B: sidan** | `ytor/studio/app/(skapa-dealer)/1-input/`, `delar/`, `texter/`, `prov/texter.test.ts`, `LAS-MIG.md`, `prov/klick/startat/sidan/personerna.ts` och `start.test.ts`, `prov/klick/LAS-MIG.md` | Läser `personrutter.ts`. Klickar igenom sidan när A:s rutter finns |

## 7. Till ledaren

1. **Dörren `lamnaSamtycke` får ett fält till, `ny`.** Den som läser den i dag påverkas inte. Ska kontraktet gå in före koden kan de raderna gå i en egen PR.
2. **För att sidan ska gå i molnet** krävs att studion är utrullad med `PUBLIK_ADRESS` och `STUDIO_DATABAS_URL` (rollen `studio`), att databasfilerna till och med 067 är körda, och att webben har `STUDIO_ADRESS`. Fillager behövs inte, och `PERSONFILER_OPPNA` ska vara osatt.
3. **Det här blir studions första rutter som används i molnet.** Omskrivningen av värden i `proxy.ts` är inte provad där. Svarar rutterna `nekad` för rätt konto gäller punkt 1 i avsnitt 7 i [planen för 6.3-F5](../6.3-F5/plan.md).
4. **Inga verkliga personers namn förrän 6.3-2 är inne.** Sidan säger det, men inget hindrar det.
5. **Ägaren behöver godkänna samtyckestexten.** Tills dess stannar varje person på *Samtycke saknas*. Öppet är vem personen ska kontakta, hur länge namnet finns kvar i databasens historik, och om andra bolags spel också ska byta namn vid raderingen.
6. `main` har ändrat `start.test.ts`, `prov/klick/LAS-MIG.md` och låsfilen sedan grenen skapades. Ta in `main` före PR:en.
