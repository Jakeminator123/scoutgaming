# 6.5-F1: programstarten, FFmpeg och installationen i CI

**Slutsats:** en fil startar alla program som dealerworkern behöver, en fil ovanpå den läser och skriver filmrutor med FFmpeg, och ett nytt jobb i CI har FFmpeg i låst version. Omkring 590 rader med prov (skattat; planens rad säger 300, skillnaden är mest prov). Inget nytt paket från npm, ingen databasfil och ingen ändring i `granser.json`.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `tjanster/dealerworker/steg.ts` | Startar ett program: ren miljö, tidsgräns, avbrott, data in och ut genom rör, antal trådar | 160 | 1 |
| `tjanster/dealerworker/steg.test.ts` | Proven av den. Node är programmet som startas, så de går överallt | 150 | 1 |
| `tjanster/dealerworker/film/ffmpeg.ts` | Läser en films uppgifter, ger exakta rutor och skriver en film av rutor | 120 | 2 |
| `prov/klick/startat/film/ffmpeg.test.ts` | Proven som behöver FFmpeg. Filmerna ritas av FFmpeg i en tillfällig mapp | 110 | 2 |
| `tjanster/dealerworker/package.json`, `prov/klick/package.json`, `package-lock.json` | Dörren `./film/ffmpeg`, och beroendet på vårt eget paket | 3 | 2 |
| `.github/workflows/ci.yml`, `verktyg/ci.test.ts` | Jobbet `klick-film`, låst ordagrant av provet | 35 | 2 |
| `LAS-MIG.md` i dealerworkern, `prov/klick` och `verktyg` | Hur man startar ett program, jobbet och kommandot | 15 | 2 |

**Regler för programstarten**

- **Miljön är en lista:** `PATH`, `LANG`, och på Windows `SystemRoot` och `WINDIR`. Allt annat måste anroparen skriva ut. Workerns adresser och nycklar följer aldrig med.
- **Hemmapp och tillfälliga filer är jobbets egen mapp,** inte datorns. Den gamla pekade på datorns. Då hade en persons bilder kunnat bli kvar när jobbets mapp töms.
- **Hela trädet dödas** vid tidsgräns och avbrott, också ett program som programmet har startat. Den gamla dödade bara det första. Ett kvarlämnat barnbarn håller rören öppna, och då väntar workern för alltid. Linux: processgruppen, först snällt och efter 5 sekunder hårt. Windows: `taskkill /T /F`.
- **Ett program som dör ger ett fel,** aldrig en väntan. Slutar det läsa i förtid men med slutkod 0 är det inget fel.
- **Felets text** har bara programmets namn, skälet och slutkoden. Det sista programmet skrev, högst 64 kB, ligger i fältet `logg`, som aldrig sparas i databasen: där kan filnamn stå. Den gamla sparade början av utskriften, där felet sällan står.
- **Trådarna** följer containerns kvot och högst en per GiB minne, som i den gamla. Låsningen till vissa kärnor följer inte med: den var ett tillval.

**Regler för FFmpeg**

- **Exakta rutor** räknas från filmens början med `trim`. Förlagan i casino söker på tid och nekar därför en film med ojämn bildtakt, som en telefon ofta ger. Priset är att en sen ruta tar längre tid att nå. Tiden mäts i 6.5-1.
- **En vriden film** från en telefon ger måtten och rutorna som man ser dem.
- **Bara riktiga filmfiler:** MP4, MOV, MKV och WebM, och FFmpeg får bara läsa filer och rör. En spellista som heter `.mp4` nekas, så en uppladdad fil kan inte få workern att hämta något annat (provat för hand: nekas).
- **Filmen som skrivs** är H.264, `yuv420p`, med början först i filen, utan ljud, plats och andra uppgifter ur källan. Den får sitt namn först när den är hel. En stoppad körning lämnar ingen halv fil.

**Lämnas till senare:** masken under bilden, nyckelrutorna, kvaliteten och räkningen av det färdiga klippet (6.5-3), upprepade rutor (6.5-6), jobbet som läser en tagning (6.5-1), Python (6.7-F4) och containern (6.4-F4).

## 2. Det ägaren ser

Inget i webben eller studion. På den egna datorn, med FFmpeg installerat:

```
node verktyg/prov.ts prov/klick/startat/film
```

## 3. Dörrar

`steg.ts` läses bara inne i dealerworkern. `@scout/tjanster-dealerworker/film/ffmpeg` är ny, och läses utifrån bara av `prov/klick`.

```ts
// steg.ts
export type Programval = {
  readonly program: string;
  readonly argument: readonly string[];
  readonly mapp: string;                                  // jobbets egen mapp, hela sökvägen
  readonly tid: number;                                   // millisekunder, alltid utskriven
  readonly avbryt?: AbortSignal;
  readonly miljo?: Readonly<Record<string, string>>;      // det enda utöver listan
  readonly indata?: AsyncIterable<Uint8Array>;
};
export type Stegskal = 'saknas' | 'startade_inte' | 'tid' | 'avbrutet' | 'slutkod' | 'for_mycket_ut';
export class Stegfel extends Error { readonly skal: Stegskal; readonly slutkod: number | null; readonly logg: string }
/** Klart först när programmet är borta och las är färdig. Kastar las eller indata dödas programmet, och det felet lämnas vidare. */
export function korProgram<T>(val: Programval & { readonly las: (ut: AsyncIterable<Uint8Array>) => Promise<T> }): Promise<T>;
/** Allt programmet skrev, som text. Högst 1 MB. */
export function textUr(val: Programval): Promise<string>;
export type Granser = { readonly cpu: string | null; readonly minne: string | null; readonly karnor: number };
/** null: ingen gräns, programmet väljer själv. */
export function antalTradar(granser?: Granser): number | null;

// film/ffmpeg.ts
export type Korning = Pick<Programval, 'mapp' | 'tid' | 'avbryt'>;
export type Takt = { readonly taljare: number; readonly namnare: number };
export type Filmfakta = {
  readonly bredd: number; readonly hojd: number;          // som filmen visas, efter vridning
  readonly rutor: number;                                 // räknade, inte lästa ur filhuvudet
  readonly takt: Takt; readonly jamnTakt: boolean; readonly ljud: boolean;
};
export type Bildform = 'rgb24' | 'rgba' | 'gray';
export function lasFilm(fil: string, korning: Korning): Promise<Filmfakta>;
/** Rutorna fran till och med till, räknat från 0. Varje bit är exakt en ruta. Kommer det färre är det ett fel. */
export function medRutor<T>(
  fil: string,
  val: { readonly bredd: number; readonly hojd: number; readonly fran: number; readonly till: number; readonly form: Bildform },
  korning: Korning,
  gor: (rutor: AsyncIterable<Uint8Array>) => Promise<T>,
): Promise<T>;
/** Ger antalet rutor. En ruta med fel storlek stoppar filmen. */
export function skrivFilm(
  fil: string,
  val: { readonly bredd: number; readonly hojd: number; readonly takt: Takt; readonly form: Bildform; readonly crf: number },
  rutor: AsyncIterable<Uint8Array>,
  korning: Korning,
): Promise<number>;
```

## 4. Prov

| Prov | Ur | Fall |
|---|---|---:|
| Programmet ser inga av workerns hemligheter, och dess hemmapp är jobbets mapp | gamla `snabblage.test.mjs`, två prov som skrivs om till ett | 1 |
| Avbrott stoppar programmet i tid | samma fil | 1 |
| Trådarna följer kvot och minne, minst en, aldrig fler än kärnorna | samma fil, räkningen ur ett prov | 1 |
| En kodare som dör ger ett fel, inte en väntan | gamla `snabb-ankare.test.mjs` | 1 |
| Tidsgränsen, barnbarnet dör också, saknat program, slutkoden, felets text utan sökväg, slutet av utskriften, för mycket text, `las` och `indata` som kastar, stora data in och ut samtidigt | Nya, `steg.test.ts` | 9 |
| Exakt första och sista ruta och rätt antal, jämn och ojämn takt, vriden film, för få rutor, spellistan som nekas, in och ut utan ljud och plats, ingen halv fil efter ett fel | Nya, `ffmpeg.test.ts` | 7 |
| Jobbet `klick-film` har exakt sina steg och den låsta versionen | `ci.test.ts`, ett fall till i listan | 1 |

Varje ritad ruta bär sitt nummer som en ljusnivå, så ett fel på en ruta syns.

**Utan FFmpeg på datorn** hoppas proven över med skälet *FFmpeg finns inte på datorn*. När `CI` är satt hoppas de aldrig över, och saknas programmet där blir de röda. `npm run kontroll` kör inte mappen, precis som proven i Chrome. Den som själv kör mappen utan FFmpeg ser skälet, men köraren slutar med kod 1, eftersom den räknar varje överhoppat prov som ett fel (se *Till ledaren*).

## 5. CI, beroenden och gränser

**Ett eget jobb, `klick-film`,** av samma form som de andra klickjobben: taket 5 minuter, två commits, `npm ci`, installationen och `node verktyg/bara-dokument.ts || node verktyg/prov.ts prov/klick/startat/film`.

- **Varför inte i databasjobben:** dealerworkerns prov delas på fyra jobb efter plats i en lista. En ny fil hos någon annan flyttar provet till ett annat jobb, så alla fyra hade behövt programmet. Därför ligger proven i `prov/klick/startat/`, som redan har egna jobb och redan står utanför `npm run kontroll`. Där kan också klickprovet i 6.5-1 ligga, som behöver både Chrome och FFmpeg.
- **Installationen** är Ubuntus eget paket genom `apt-get`, utan ny action: `ffmpeg=7:6.1.1-3ubuntu5`. Det är versionen i Ubuntu 24.04 (läst hos Ubuntu). Finns inte just den versionen blir jobbet rött. Apt prövar signaturen. Bara Ubuntus egna källor läses, så att ett fel hos någon annan inte stoppar CI.
- **Tiden:** omkring 90 sekunder för jobbet, varav 30 för installationen (skattat). Det långsammaste jobbet tog 164 och 167 sekunder i två körningar på `main` (mätt), så hela körningen blir inte längre.
- **Installationen går också när en PR bara ändrar dokument.** Annars måste provet av genvägen skrivas om.

**Beroenden:** `prov/klick` får `@scout/tjanster-dealerworker` som utvecklingsberoende. Det är vårt eget paket. `granser.json` ändras inte.

**Delade filer:** i `ci.yml` jobbet sist före `slut` och ett ord i `needs`. I `ci.test.ts` en rad i `TUNGA`, steget för installationen, och mappen i de två listorna över klickmappar.

## 6. Delar

1. **Programstarten:** `steg.ts` och `steg.test.ts`. Skriver först av allt typerna och signaturerna i avsnitt 3.
2. **FFmpeg och CI:** resten. Läser dörren i `steg.ts` som del 1 skriver först, och prövar sina filmer när del 1 är klar.

## Till ledaren

- **Programmet till PR-texten:** FFmpeg `7:6.1.1-3ubuntu5` ur Ubuntu 24.04, bara i jobbet `klick-film`, låst med versionen i `apt-get install` och i `ci.test.ts`.
- **Första körningen i CI är beviset för installationen.** Den går inte att prova på den här datorn.
- **Två versioner:** den här datorn har FFmpeg 9.0.1. Koden använder bara flaggor som finns i båda. 6.4-F4 väljer containerns version och bör hålla sig till 6.1 eller köra de här proven mot sin.
- **Köraren och överhoppade prov:** ska en körning av mappen utan FFmpeg ge slutkod 0 behövs ett undantag i `verktyg/prov.ts`, som bara gäller utan `CI`. Leveransen ändrar inte den filen. Förslag: låt det vara, som för Chrome.
