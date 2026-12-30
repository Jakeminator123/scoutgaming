# 4a: paketfilmen

**Slutsats:** en filmspelare i `visning/scen3d` och scenen *Paketfilmen* på provsidan, som spelar en hel runda ur F15:s graf. Omkring 1 440 rader med prov (skattat; planens rad säger 900). Inget nytt utifrån, ingen ändring i `granser.json`. Beställningen är [rorelsepaketet.md](../../rorelsepaketet.md), avsnitt 5, *4a i klartext*.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `visning/scen3d/typer.ts` | Filmens typer (avsnitt 3), sist i filen | 60 | 1 |
| `visning/scen3d/filmspelare.ts` | Kön: två huvuden som turas om, bytet i skarven, väktaren. Varken three eller webbläsare, tiden skickas in | 150 | 1 |
| `visning/scen3d/filmkalla.ts` | Huvudet med ett videoelement. Filmen hämtas hel och spelas ur minnet | 80 | 1 |
| `visning/scen3d/index.ts` | `film()` på uppspelaren, och slingan medan filmen går | 60 | 1 |
| `visning/scen3d/nyckel.ts` | Ren räkning: hur grön bakgrunden är i en bild | 40 | 2 |
| `visning/scen3d/filmyta.ts` | Ytan i kamerans siktlinjer, och nyckeln i grafikkortet | 100 | 2 |
| `prov/klick/sida/rundan.ts` | Rundans steg, och spelplanen: filmbitar, och korten i varje ruta | 120 | 3 |
| `prov/klick/sida/ritad-film.ts` | Den ritade bildkällan: grönt och en form som rör sig | 50 | 3 |
| `prov/klick/sida/paketfilmen.ts` | Scenen. En rad var i `lista.ts` och `start.ts`, och `Filmsida` i `kontrakt.ts` | 120 | 3 |
| `prov/klick/paketet.ts` | Slår upp en film i paketmappen genom listan | 60 | 4 |
| `prov/klick/provsida.ts`, `sida/mall.ts` | `--paket`, adressen `/film/<tolv tecken>.mp4`, och raden om ritade filmer | 45 | 4 |
| `prov/klick/mat-gront.ts` | Mäter det gröna i en film ur varje mapp och kategori | 55 | 4 |
| Prov (avsnitt 4) och två `LAS-MIG.md` | | 500 | alla |

**Reglerna i filmspelaren**

- **Skarven:** första ledet börjar i sin första ruta, varje senare i sin andra. Skarvrutan visas alltså en gång. Bitar i följd ur samma film är ett led, utan byte.
- **Bytet** sker när ledets sista ruta har visats. Rutan läses ur filmens egen tid (`mediaTime`), inte ur klockan. En ruta förbi ledets sista ritas aldrig.
- **Nästa klipp** hämtas tidigt men ställs fram 0,75 s före skarven. Är ledet kortare ställs det fram direkt.
- **Allt ritas en gång före start:** båda huvudenas bilder, nyckeln och ett kort. Då är `minne()` också lika efter varje start.
- **Väktaren:** kommer ingen ny ruta på 3 s, eller går filmen inte att läsa, står den senaste bilden kvar och ledets rutor räknas av klockan. Korten läggs därför ändå.
- **Kort och film ritas i samma bild.** Filmspelaren frågar efter korten för rutan den just visar, så att de aldrig hamnar ur takt.
- **Djup:** filmen ritas sist, över korten, så att handen täcker kort på bordet. Så säger förplanen (kortlagret ligger under filmen).

**Nyckeln** kalibreras per film från början, i rutan där filmen ställs fram. Den rutan är en ställning, alltså samma bild som en skarvbild. Måttet är grönt minus det största av rött och blått, och medianen bland de gröna punkterna är filmens nivå. Tröskel och tolerans är andelar av nivån. Ingen färg står i koden. Hittas inget grönt visas filmen inte, och ledet går som ett bortfallet.

**Korten** följer listans `kort`: från följdens första ruta med `tar` är kortet borta ur lagret, och från den sista med `lagger` ligger det där. Det dolda kortet får sitt motiv först när vändningen lägger tillbaka det. Listan säger inget om kort i insamlingen. Del 3 tittar därför på filmen: visar den egna kort försvinner platsens kort i ledets första ruta, annars används `insamling()`. Vad det blev står i kvittot.

**Rundan** är en spelare på plats 2: två kort var, väntan i vilan, vändningen, dealerns tredje kort och insamlingen. Kontrollräknat på dagens lista: 532 rutor, 15 led ur 12 filmer, ingen lucka. Slingan för väntan kommer till en gång, 31 rutor.

**Lämnas till 4b:** mask, `innehall/filmklipp`, *Prova egna filmklipp*, övertoning, och delar av bilden prövade på riktig film. **Till 3b och 6a:** egen sko och slask, val av variant, marker, händernas skugga på filten.

## 2. Det ägaren ser

```
node prov/klick/provsida.ts --paket <mapp med uppackat paket> --filer <mapp med bord.glb> --port 4520
```

Öppna `http://127.0.0.1:4520/?scen=paketfilmen`. Dealern går från vilan till skon, ger korten till plats 2 och sig själv, vänder, tar ett tredje kort, samlar in och är tillbaka i vilan. Sedan börjar rundan om. Korten ligger kvar efter landningen. Filt och bakgrund går att byta. Kortet i handen är filmens och byter motiv när det landar. Filmens egen sko och slask syns.

Utan `--paket` spelas samma runda med ritade bilder, och sidan säger det. Utan `--filer` ligger allt på provbordet.

Skärmbilder till granskaren, utanför repot: vilan, kortet i luften, kortet lagt och dealerns kort, i 1366 och 390 punkters bredd.

## 3. Dörrar

`@scout/visning-scen3d` får typerna, `videohuvud`, `matGront` och en metod. Alla fält är `readonly`.

```ts
type Filmklipp = {
  adress: string; bilderPerSekund: number;
  bild: { bredd: number; hojd: number };                            // filmens egna punkter
  utsnitt: { x: number; y: number; bredd: number; hojd: number };   // var i kamerans bild den ligger, i kamerans punkter
  genomskinlighet: 'gron';                                          // 4b lägger till masken
};
type Filmled = { klipp: Filmklipp; forsta: number; sista: number }; // rutor i filmen, båda med
type Filmhuvud = {
  bild: unknown;                                                    // det som ritas: video eller canvas
  ladda(klipp: Filmklipp, ruta: number): void | Promise<void>;      // stilla på rutan när det är klart. Nekas om filmen inte går
  spela(): void; stanna(): void;
  ruta(): number | null;                                            // rutan som syns
  slapp(): void;
};
type Filmval = {
  led: readonly Filmled[];
  huvud: () => Filmhuvud;                                           // körs två gånger
  kort(led: number, ruta: number): Bordsbild;                       // samma objekt när inget har ändrats
  klar?(): void;
};
type Film = {
  redo: Promise<void>;
  spela(): void;                                                    // från början
  stall(led: number, ruta: number): void | Promise<void>;           // stannar. Genast med ett huvud som laddar genast
  stang(): void;
};
type Gronmatt = { niva: number; spridning: number; andel: number }; // 0 till 1
// Uppspelare, sist:
film(val: Filmval): Film;                                           // efter klar. En ny film stänger den förra
// Nya funktioner i dörren:
function videohuvud(hamta?: (adress: string) => Promise<Blob>): Filmhuvud;
function matGront(punkter: ArrayLike<number>): Gronmatt | null;     // RGBA. null: inget grönt

// Inne i visning/scen3d, mellan del 1 och del 2:
type SkapaFilmyta = (scen: Scene, kamera: Kamera) => Scendel & {
  forbered(huvud: 0 | 1, bild: unknown, klipp: Filmklipp, gront: Gronmatt): void; // laddar upp bilden, visar den inte
  visa(huvud: 0 | 1): void;                                         // huvudets bild som den är nu
};

// Inne i prov/klick, mellan del 3 och del 4:
const FILMADRESS = '/film/';                                        // sida/mall.ts
// body har data-paket="ja" när servern har ett paket
type Filmsida = Omit<Kortsida, 'stall'> & {
  stall(ruta: number): void | Promise<void>;
  plan: Spelplan;                                                   // led, antal rutor, och rutan där varje kort landar
  gront(avtryck: string): Promise<Gronmatt | null>;                 // de tolv tecknen
};
```

## 4. Prov

Inget flyttas: casinos filmspelare har inga egna prov av kön. Omkring 32 nya fall. Inget antal ur paketet står i dem.

| Fil | Visar | Fall |
|---|---|---:|
| `visning/scen3d/prov/filmspelare.test.ts` | Med påhittade huvuden och egen klocka: skarvrutan en gång, inget byte före sista rutan, ingen ruta förbi ledet, fram 0,75 s före, start som uteblir, film som fastnar, film som inte går att läsa, sista ledet, `stall`, `stang` | 11 |
| `visning/scen3d/prov/filmyta.test.ts` | Hörnen hamnar i kamerabildens hörn genom `tillBild`, också för ett utsnitt. Nivån för två olika gröna, skugga och brus, och en bild utan grönt | 6 |
| `prov/klick/sida/rundan.test.ts` | Egen liten lista: bitar ur samma film blir ett led, kortet tas och läggs i rätt ruta, det dolda motivet, insamlingen, en lucka stoppar inget | 6 |
| `prov/klick/paketet.test.ts` | Egen liten mapp: rätt film ger rätt byte. `..`, absolut sökväg, länk ut ur mappen, okänt avtryck, fil med andra byte och fel paket nekas. Inget fel bär ett filnamn | 6 |
| `prov/klick/startat/sidan/paketfilmen.test.ts` | I Chrome med ritade bilder: bakgrunden syns där filmen är grön, formen täcker, kortet syns efter landningen och är kvar i sista rutan före insamlingen, rundan går av sig själv genom en skarv | 3 |

De ritade filmerna har olika grönt, så att nyckeln per film prövas i CI. `scenlistan.test.ts` öppnar scenen med varje filt och bakgrund av sig själv: sju starter till. `klick-sidan` tog 1 min 44 s av 5 i senaste körningen på `main`. Väntat tillägg är 30 till 45 s (skattat), och hopsättningen mäter.

**Bara med paketet, på egna datorn:** `node prov/klick/mat-gront.ts --paket <mapp>` (nivå och avvikelse per mapp och kategori, aldrig per fil), hela rundan i Chrome, och en runda där en film nekas.

## 5. Beroenden

- `prov/klick/package.json`: `@scout/innehall-rorelser` som utvecklingsberoende, och samma rad i `package-lock.json`. Det är ett eget paket i repot, som i F15a.
- `granser.json`: inget. `visning/scen3d` läser bara `innehall/bord`, som i dag, och `prov/` ligger utanför lagren.
- Delade filer med små ändringar: `visning/scen3d/index.ts` och `typer.ts`, `prov/klick/sida/lista.ts`, `start.ts` och `kontrakt.ts`.

**Till ledaren**

- Beställningen säger att kortlagret hamnar rätt *över* filmen, förplanen att det ligger *under*. Planen följer förplanen: annars syns korten ovanpå handen.
- Blir leveransen över 1 500 rader går `mat-gront.ts` till 4b. Mätningen görs ändå, med ett löst skript utanför repot.
- PR:en kräver att F15 är inne.

## 6. Delarna

| Del | Skriver i |
|---|---|
| 1 `spelaren` | `visning/scen3d/{typer,filmspelare,filmkalla,index}.ts`, `prov/filmspelare.test.ts`, `LAS-MIG.md` |
| 2 `bilden` | `visning/scen3d/{nyckel,filmyta}.ts`, `prov/filmyta.test.ts` |
| 3 `rundan` | `prov/klick/sida/{rundan,ritad-film,paketfilmen,lista,start,webbtyper}.ts`, `sida/rundan.test.ts`, `kontrakt.ts`, `startat/sidan/paketfilmen.test.ts` |
| 4 `servern` | `prov/klick/{paketet,provsida,mat-gront}.ts` med prov, `sida/mall.ts`, `package.json`, `LAS-MIG.md`, rotens `package-lock.json` |

Del 1 skriver typerna i avsnitt 3 först av allt, i `typer.ts` och `index.ts`, och de andra läser dem där. Del 4 skriver först beroendet, `FILMADRESS` och `data-paket`. Tills de finns gäller signaturerna här.
