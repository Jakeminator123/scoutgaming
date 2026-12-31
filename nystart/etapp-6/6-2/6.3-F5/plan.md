# 6.3-F5: uppladdningen

**Slutsats:** omkring 1 400 rader med prov (skattat; förplanen sade 550) i tre delar som byggs samtidigt. Ingen databasfil, inget yttre beroende, inget i molnet. Filer med en person nekas av servern tills `PERSONFILER_OPPNA` är satt. I produktionen syns inget nytt: där finns inget fillager än.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `ytor/studio/filrutter.ts` (ny) | Kontraktet mellan rutterna och webbläsaren, avsnitt 3. Ren kod. **Skrivs först av allt** | 60 | A |
| `ytor/studio/grind.ts` (ny) | `personfilerOppna()`: bara värdet `ja` öppnar | 15 | A |
| `ytor/studio/lager.ts` (ny) | Studions fillager, eller `null`. I dag bara det på den egna datorn | 90 | A |
| `ytor/studio/miljo.ts` | `ruttapp()` och en delad `pool()` | 30 | A |
| `ytor/studio/varden.ts` (ny), `sida.ts`, `proxy.ts` | `publikaHuvuden` flyttas till en fil som proxyn får läsa, och proxyn använder den för `/api/` | 30 | A |
| `ytor/studio/app/api/filer/tillstand/`, `filer/[tillstand]/klar/`, `fil/[id]/` (`route.ts` och `rutt.ts`) | De tre rutterna | 190 | A |
| `ytor/studio/delar/uppladdning.ts` (ny) | Avtryck, tillstånd, sändning, slutanrop, avbryt. Utan React | 150 | B |
| `ytor/studio/delar/filmottagning.tsx` (ny) | Välj, dra, frågan, förlopp, avbryt | 150 | B |
| `ytor/studio/texter/uppladdning.ts` (ny), `2-docka/page.tsx` | Orden. *En egen docka* på steg 2, bara när ett fillager finns | 60 | B |
| `prov/klick/startprogram/fillagret.ts` (ny), `studion.ts`, `start.ts` | Ett fillager på den egna datorn, i en tillfällig mapp som tas bort vid stopp | 140 | C |
| `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Rutterna, grinden, värden, fillagret | 45 | A, C |
| Prov | Avsnitt 4 | 440 | A, B, C |

**Avgöranden**

1. **Grinden prövas på servern i varje steg:** när tillståndet begärs, i slutanropet och när ett redan klart slutanrop upprepas. Saknas värdet, eller är det något annat än exakt `ja`, är den stängd. Den nekar varje fil med person, också beviset. Värdet står aldrig i en incheckad fil. Startprogrammet skickar bara vidare det som den som startar själv har satt.
2. **Med öppen grind krävs `kravPerson(…, 'bygga')`** både vid tillståndet och i slutanropets transaktion. Därför går beviset för samtycket inte att ladda upp här: det kommer före samtycket, och fil och samtycke ska skrivas i samma transaktion. Den vägen byggs i 6.3-3.
3. **Slaget `personer` utan person nekas alltid** (`felformad`). Annars gick grinden att gå runt genom att utelämna personen.
4. **Slutanropet får personen först av `slutforUppladdning`**, för `lasTillstand` ger varken slag eller person. Ett nej där rullar tillbaka allt. Filen ligger då kvar i lagret utan rad och tas av städningen (6.3-F4).
5. **Slag och typer står i en tabell på servern**, en rad per slag: `dockor` (3D-fil), `rorelser` (3D-fil), `filmklipp` (mp4, webm, mov), `personer` (bild, film, pdf). Allt annat nekas. 6.1-5 lägger till sina rader. Tak 250 MB per fil (mitt val): avtrycket räknas på hela filen i webbläsarens minne. 6.5 höjer det om en tagning kräver det.
6. **`GET fil/[id]` svarar likadant, `saknas`, för** okänt id, fel form, fel slag, begärd bort, och en person som inte är aktiv. Rätten prövas först, av `skyddad()`. Rutten fanns inte, så rörelser släpps ut härifrån också. Personens läge läses med `raderingsfoljd`, den enda dörren i dag.
7. **Värden.** Webben skickar `/studio` vidare, så begäran bär studions egen värd, och `skyddad()` hade nekat varje rutt. Regeln i `verktyg/form.ts` tillåter inget omslag. Proxyn skriver därför om värd och protokoll för `/api/`, men aldrig `origin` eller `sec-fetch-*`. Det räcker på den egna datorn (läst i Next). **I molnet är det inte provat**, se avsnitt 7.
8. **Bygget** läser rutterna utan inställningar, och `app()` kastar då. `ruttapp()` ger i stället en app som nekar allt. `app()` för sidorna är oförändrad.
9. **Webbläsaren vet inget om leverantören:** tillståndet svarar med en adress och de huvuden som ska med. Molnets lager (5.1 F11) byts in i `lager.ts` utan att skärmen ändras.
10. **Fillagret på den egna datorn** ligger på samma adress som sidan, så säkerhetsregeln ändras inte. Uppladdningens adress är signerad och gäller en sökväg, en typ, en storlek och en tid. Studion godtar bara ett sådant lager på `http://localhost`.
11. **Klart är bara ett ja från slutanropet.** Dubbla tryck ger en uppladdning. Avbryt stoppar sändningen, och slutanropet görs aldrig. Tappas svaret på slutanropet frågar skärmen igen med samma tillstånd och får samma fil.
12. **Frågan *Syns en verklig person?* har *Ja* förvalt.** *Ja* kräver en vald person ur en lista som sidan skickar in, och med tom lista är knappen låst och säger varför. *Nej* skickar filen utan person. Skärmen avgör aldrig, den frågar bara.
13. **Filnamnet lämnar aldrig webbläsaren.** Fel är koder.

**Lämnas**

| Vad | Till |
|---|---|
| Beviset för samtycket. Dealerns rad, och *Nej* i journalen (`dealer.person_denied`) | 6.3-3 |
| Listan över personer | 6.3-1 |
| Molnets fillager och dess värd i säkerhetsregeln | 5.1 F11 |
| Radering av filer utan rad | 6.3-F4 |

Blir leveransen över 1 500 rader flyttas uppspelning av en del av en film (`Range` i `fil/[id]`) till 6.5.

## 2. Det ägaren kan se

`node prov/klick/start.ts --port 4850`, logga in med Scouts konto som skrivs ut, och öppna `http://localhost:4850/studio/2-docka`. Under *En egen docka*: dra in en 3D-fil. *Ja* är förvalt och låst, för inga personer finns än. Välj *Nej*, tryck *Ladda upp*, se förloppet och *Filen är mottagen*. Prova också *Avbryt* och en fil av fel typ. Filen försvinner när programmet stoppas, och ingen dealer skapas än.

## 3. Dörrar

```ts
// ytor/studio/filrutter.ts (ren, läses också av webbläsaren)
export type Uppladdningsslag = 'dockor' | 'rorelser' | 'filmklipp' | 'personer';
export const TILLATNA: Readonly<Record<Uppladdningsslag, { typer: readonly string[]; hogst: number }>>;
/** POST /studio/api/filer/tillstand */
export type Tillstandsfraga = { slag: Uppladdningsslag; person: string | null; sha256: string; bytes: number; typ: string };
export type Tillstandssvar = { id: string; adress: string; huvuden: Readonly<Record<string, string>>; gallerTill: string };
/** POST /studio/api/filer/[tillstand]/klar, med tom kropp {} */
export type Klarsvar = { fil: { id: string; sha256: string; bytes: number; typ: string } };

// ytor/studio/grind.ts
export function personfilerOppna(miljo?: Readonly<Record<string, string | undefined>>): boolean;

// ytor/studio/lager.ts
export type Studiolager = { privat: PrivatLager; tillstand(rad: Tillstandsrad): Promise<Tillstandssvar> };
export function lagret(miljo?: Readonly<Record<string, string | undefined>>): Studiolager | null; // null: rutten svarar 503

// ytor/studio/miljo.ts
export function ruttapp(): App;       // kastar aldrig
export function pool(): Databaspool;  // en per process

// ytor/studio/delar/filmottagning.tsx
export function Filmottagning(val: {
  slag: Uppladdningsslag; rubrik: string; personer: readonly { id: string; namn: string }[];
  onKlar(fil: Klarsvar['fil'], person: string | null): void;
}): ReactNode;

// ytor/studio/delar/uppladdning.ts
export type Uppladdningsfel = 'fel_typ' | 'for_stor' | 'tom' | 'nekad' | 'samtycke' | 'utloggad' | 'natet' | 'gick_inte';
export function skapaUppladdning(verktyg: Verktyg): { starta(fil: Blob, val: { slag: Uppladdningsslag; person: string | null }): Promise<Utfall>; avbryt(): void };
```

Rutterna: `POST filer/tillstand` och `POST filer/[tillstand]/klar` kräver `innehall.skriva`, `GET fil/[id]` kräver `innehall.lasa`. Alla är `skyddad()`, ytan scout och vyn utvecklare.

## 4. Prov

| Var | Vad | Nya fall | Del |
|---|---|---:|---|
| `ytor/studio/prov/grind.test.ts`, `lager.test.ts`, `rutter.test.ts` | Bara exakt `ja` öppnar. Ett lager som inte är localhost nekas. Raden i `rutt.ts` stämmer med koden | 6 | A |
| `ytor/studio/prov/proxy.test.ts`, `miljo.test.ts` (utökas) | Värden skrivs om bara för `/api/`, `origin` aldrig. Utan inställningar nekar rutten allt och importen kastar inte | 3 | A |
| `ytor/studio/delar/prov/uppladdning.test.ts` | Två tryck ger en uppladdning. Avbryt i varje steg ger inget slutanrop. Tappat svar frågas om. Fel typ och storlek stoppas före sändning. Inget fel bär filnamnet | 8 | B |
| `prov/klick/startprogram/fillagret.test.ts`, `webben.test.ts` | Fel signatur, för sen, för stor och samma fil två gånger nekas. Studions miljö får bara de nya värdena | 5 | C |
| `prov/klick/startat/sidan/uppladdningen.test.ts`, mot en riktig databas | Se nedan | 9 | C |
| `prov/klick/startat/sidan/start.test.ts` | Ett steg: hela vägen genom fördelaren, webben och studion. Körs av CI | 1 | C |

Databasprovet: grinden stängd nekar person vid tillståndet, i slutanropet för ett tillstånd som beställdes medan den var öppen, och vid upprepat slutanrop. Öppen grind nekar utan samtycke, med återkallat samtycke och när personen raderas mellan stegen. Neutral docka går igenom med stängd grind. `personer` utan person nekas. En annans tillstånd nekas. Två slutanrop ger en fil. En ofullständig fil blir aldrig klar. `fil/[id]`: utloggad, bolagskonto, konto utan rätt, person som raderas, och fil begärd bort. De två sista ger samma svar som ett okänt id.

**Ur gamla repon:** ett fall skrivs om, ur `dealer-lifecycle.test.mjs`: ett gammalt tillstånd väcker inget, här genom rutten. Övriga fall om filer finns redan i `grund/filer`, och de tre om förarbete kom med 6.1-F2.

## 5. Beroenden och gränser

- `ytor/studio/package.json`: `@scout/grund-filer` och `@scout/innehall-personer`. `prov/klick/package.json`: samma två som utvecklingsberoenden. Låsfilen följer med. Inget yttre beroende.
- `granser.json`: ingen ändring väntas. Studion får redan läsa `grund` och `innehall`, och webbläsarens kod läser bara `@scout/grund-filer/format`.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: rutterna** | `ytor/studio` utom det som är B:s, båda `package.json` och låsfilen | Inget. Skriver `filrutter.ts`, signaturerna och beroendena först av allt |
| **B: filmottagningen** | `ytor/studio/delar/filmottagning.tsx`, `delar/uppladdning.ts`, `delar/prov/uppladdning.test.ts`, `texter/uppladdning.ts`, `app/(skapa-dealer)/2-docka/` | Läser `filrutter.ts` och `lager.ts` |
| **C: datorn och databasprovet** | `prov/klick/startprogram`, `prov/klick/start.ts`, `prov/klick/startat/sidan/uppladdningen.test.ts` och `start.test.ts`, `prov/klick/LAS-MIG.md` | Läser `filrutter.ts` och `lager.ts`. Kör databasprovet när A:s rutter finns |

Mellan A och C gäller tre inställningar som studion får: `FILLAGER` (adressen `http://localhost:<port>/lokala-filer/lager`), `FILLAGER_NYCKEL` (slumpad vid varje start) och `PERSONFILER_OPPNA`.

## 7. Till ledaren

1. **Innan rutterna används i molnet: prova värden där.** Håller inte omskrivningen i proxyn behövs ett val i `grund/konton`: `Appval` får `bakomVidareskick?: true`, och `skyddad()` prövar då mot `ursprung` i stället för begärans värd, med `origin` och `sec-fetch-*` oförändrade.
2. `grund/filer`: `lasTillstand` bör också ge `slag: Slag` och `personId: string | null`. Då kommer grindens nej före läsningen av filen.
3. `innehall/personer/lagring`: `lasFilensPersonlage(db: Las, filId: string): Promise<'active' | 'erasing' | 'erased' | null>`, ur `SELECT person_status AS lage FROM studio.person_files WHERE asset_id = $1`. `null` när filen inte hör till någon. **Ska vara inne innan något skriver `studio.person_inputs`** (6.5 och 6.7): underlaget får sakna personens märke, och `fil/[id]` ser i dag bara märket. Ett prov i `ytor/studio` fäller den som går före. Dörren ersätter också `raderingsfoljd` i rutten, som räknar allt som ska bort bara för att ge läget.
4. `grund/konton`: `Anrop` bär inte huvudena. `fil/[id]` läser `Range` med `headers()` ur Next så länge.
5. 6.3-3 bygger vägen för beviset. Grinden gäller där också.

## 8. Avvikelser efter bygget

- **2 300 rader i stället för 1 400,** ungefär hälften prov, utan låsfilen och kvittona. Uppspelning i delar (`Range`) flyttades inte till 6.5: den är 19 rader, så flytten hade inte gjort leveransen mindre.
- `Stegsida` fick en plats för innehåll, så att *En egen docka* ligger i sidans huvuddel, före *Förra* och *Nästa*.
- `GET fil/[id]` svarar också på `HEAD`, med samma skydd. Next hade annars lämnat filen öppen.
- Proxyn ger `/api/` en egen säkerhetsregel som inte tillåter något. Next behåller proxyns regel och kastar ruttens.
- Raderas personen mellan stegen svarar slutanropet `ogiltig_data`, för databasens spärr säger nej först. Skärmen säger då att personens ja inte gäller längre.
