# PR 8: filma dockan, och en hand med filmdealern

**Slutsats:** omkring 2 000 rader med prov (skattat; förplanen sa 1 200), i tre delar. Ett kommando filmar den neutrala dockan med mask i en hel tagning, kort 1 till plats 1–4, och kapar den till fyra klipp. Startprogrammet lägger in dem som en filmdealer, och *Spela en hel hand* går med henne i den grå studion. Servern avgör varje kort. En film som saknas, är trasig eller dröjer ändrar inget kort och inget utfall. Inga pengar, ingen databasfil, inget nytt yttre beroende, inget köp.

Ökningen är lagringen av filmklipp och låsningen av en filmscen. Förplanen räknade med att de fanns.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `tjanster/dealerworker/filma/mapp.ts` | Filmmappens form. Skriver den hel eller inte alls, och läser och prövar den | 120 | filmningen |
| `tjanster/dealerworker/filma/plan.ts` | Ren kod: tagningens rutor, snitten och kortspåren ur dockans bakade filer | 110 | filmningen |
| `tjanster/dealerworker/filma/index.ts` | Dörren: filmar, kapar, skriver mappen. Den som ritar skickas in | 130 | filmningen |
| `innehall/filmklipp/maskbild.ts` | Ren kod: en ritad ruta blir bild överst och mask under, genom `maskkurva.ts` | 40 | filmningen |
| `visning/scen3d/inspelning.ts` | Ritar dockan utan bakgrund, med egen skugga och hål för bord, sko, slask och kortet i handen | 170 | filmningen |
| `prov/klick/filma-dockan.ts`, `prov/klick/sida/filma.ts` | Kommandot, och sidan som ritar i datorns Chrome | 150 | filmningen |
| `innehall/filmklipp/lagring.ts` | Sparar, godkänner och läser en filmdealers version | 150 | innehållet |
| `innehall/scener/lagring.ts`, `kontroll.ts` | `frysFilm`. Stoppet för utläggning flyttar från `scenbrister` till `provaScen`. `lasAllaScener` lämnar filmscenerna utanför chefens lista tills dess | 50 | innehållet |
| `jobb/startinnehall/filmdealern.ts`, `id.ts`, `jobb/startinnehall.ts` | *Standarddealern på film* och den låsta *Filmscenen*. Flaggorna `--film` och `--godkann-filmen` | 150 | innehållet |
| `prov/klick/startprogram/*`, `demo/startinnehall.ts`, `start.ts` | Flaggan `--film`, och filernas adress till studion | 40 | innehållet |
| `visning/scen3d/filmdealer.ts` | Spelar en plans led med film, så som dockan gör | 140 | handen |
| `4-gra-studio/filmhanden.ts`, `handen.ts`, `dockhallaren.ts`, `gra-studio.tsx`, `page.tsx`, `spela.tsx`, `valj.tsx`, `ytor/studio/filer.ts`, texterna | Handen med vald filmdealer | 170 | handen |
| Prov, avsnitt 4, och `LAS-MIG.md` i sex mappar | | 600 | alla |

**Avgöranden**

1. **Ett svep.** Fyra hela givar i följd, skon till skon, med delad skarvruta. Klippen kapas ur tagningens film och ritas inte var för sig. Därför visar två klipp samma bild i skarven.
2. **30 bilder per sekund**, inte 24 som i scenytans plan. Listan och de bakade filerna har 30. Filmens ruta är då rörelsens ruta, och knutarna stämmer exakt.
3. **1280 × 720 och masken under.** Kamerans hela bild, 1728 × 972, ryms inte med mask i det som en telefon ska klara (`overTaket`).
4. **Snitten är 6.5:s `Snitt`** och prövas med `provaTagning` och `provaSnitt`, med `kort: 'syns-inte'`. 6.4-3 läser mappen och sparar tagningen. Här sparas den inte: bara dealerworkern får skriva den raden, och filen ska ligga privat.
5. **Hela eller inget.** Allt skrivs i en tillfällig mapp bredvid, som byter namn sist. En mapp som redan finns skrivs bara över om den är en filmmapp. Ctrl+C städar direkt. Dör processen ändå tar nästa körning på samma plats bort den halva mappen.
6. **Samma indata ger samma filer** på samma dator. En annan dator kan ge andra bildpunkter, men alltid samma snitt, kortspår och uppgifter. Tiden skrivs ut och står aldrig i mappen.
7. **Metoden** `docka-filmad` och `kvalitet: null` står på varje klipp. `generation` räknas ur dockans fil, så senare tagningar av samma docka går ihop med de här.
8. **Fasta nummer**, som dockscenerna: filmdealerns version 1 och scenens version 1. En annan film i samma databas ger en mening som säger det, och inget ändras.
9. **Filmdealern har samma yta som dockan** mot handen: `spela`, `stall`, `ruta`, `rutor`, `stang`. 5.2 PR 7 kan ge den till scenspelaren.
10. **Alla filmade led i ett steg** är ett enda anrop till `film()`. Kort utan klipp läggs på sin tid, i planens ordning. Sista bilden står kvar.

| Det här går fel | Det här händer |
|---|---|
| Filmen eller spåret saknas eller dröjer över 4 s | Klippet väljs bort i den handen, och kortet läggs direkt |
| Filmen går inte att spela, eller startar inte i strömsparläge | Klockan räknar rutorna efter 3 s, och korten ligger på samma plats |
| Bilden rör sig inte på 4 s | Steget ställs i sitt slut, som med dockan |
| Filmdealern har inga klipp, eller ingen är vald | Knappen är avstängd och säger varför |
| Filmdealern har klipp bara till en del av korten | Sidan säger vilka kort som har film, räknat ur klippen, och att resten läggs ändå |

**Lämnas:** filmdealern vid spelarens bord och utläggning av en filmscen (5.2 PR 7). Tagningen i databasen och jobbet (6.4-3). Fler tagningar: resten av handen läggs utan film. Rörelsens fart i film. Filmerna i molnet. **Film på kartan i steg 3** (*Spela* och *Spela med grannarna*): förplanens avsnitt 2 och raden 5e lade den här, men den är inte byggd. Föreslagen leverans är 6.2-1, som lägger dealerns egna klipp på kartan. Ledaren avgör och rättar förplanen.

## 2. Det ägaren kan se

```
node prov/klick/filma-dockan.ts --ut <ny mapp utanför repot> [--docka <mapp med dockan>] [--grafikkort]
node prov/klick/start.ts --port 4840 --med-spel --film <samma mapp> [--docka <samma mapp med dockan>] [--filer <mapp med bord.glb>]
```

Utan `--docka` filmas provdockan. Filmen hör till sin docka, så båda kommandona ska ha samma.

1. Kommandot visar hur långt det har kommit. Sist skriver det antal klipp, tid, rutor per sekund och MB. Tagningen är 8,4 s. Utan grafikkort tar den 1 till 5 minuter (skattat ur 1 till 4 rutor per sekund, mäts här).
2. Logga in på `http://localhost:4840/logga-in` med Scoutkontot, välj *Utvecklare* och öppna steg 4, *Grå studio*.
3. Välj *Film* och *Standarddealern på film*. Under *Visa mer*: välj handen *Fullt bord*.
4. Tryck *Spela en hel hand*. Hon delar kort 1 till plats 1–4. Resten läggs utan film, och handen går klart med utfallet per plats.
5. Samma sak på 390 punkter.

## 3. Dörrar

```ts
// @scout/tjanster-dealerworker/filma (ny)
export type Filmpost = {
  readonly form: 1; readonly uppgift: Tagningsuppgift; readonly snitt: Snitt;
  /** SHA-256 för tagning.mp4. */ readonly avtryck: string;
  /** <namn>.mp4 och <namn>.json, en Uppgiftsfil. */ readonly klipp: readonly { readonly namn: string; readonly avtryck: string }[];
};
export type Filmklippsfil = { readonly namn: string; readonly uppgift: Uppgiftsfil; readonly film: Uint8Array };
export type Ritare = (ruta: { readonly stallning: Stallning; readonly kort: Fyrhorning | null }) => Promise<Uint8Array>;
export function planeraTagning(docka: Dockfiler): {
  readonly uppgift: Tagningsuppgift; readonly snitt: Snitt;
  readonly rutor: readonly Parameters<Ritare>[0][]; readonly klipp: readonly { readonly namn: string; readonly uppgift: Uppgiftsfil }[];
};
export function filmaDockan(val: { docka: Dockfiler; ut: string; rita: Ritare; korning: Korning; vidRuta?(klara: number, alla: number): void }): Promise<Filmpost>;
/** Kastar Stopp med en mening när mappen inte är hel. Säger aldrig vad mappen heter. */
export function lasFilmmapp(mapp: string): Promise<{ readonly post: Filmpost; readonly klipp: readonly Filmklippsfil[] }>;

// @scout/innehall-filmklipp/maskbild (ny). RGBA med förmultiplicerad färg, översta raden först, till rgb24 i dubbla höjden
export function maskbild(rgba: Uint8Array, bild: { readonly bredd: number; readonly hojd: number }): Uint8Array;

// @scout/visning-scen3d/inspelning (ny). Bara i webbläsaren
export function skapaInspelning(val: { docka: string; bord: string; bild: { bredd: number; hojd: number }; tillbehor: Tillbehorsval }):
  Promise<{ ruta(stallning: Stallning, kort: Fyrhorning | null): Uint8Array; stang(): void }>;

// @scout/innehall-filmklipp/lagring (nytt i en dörr som finns). Rollen studio skriver
export type Dealerklipp = Pick<Filmklipp, 'handling' | 'plats' | 'hand' | 'kort' | 'riktning' | 'fran' | 'till' | 'rutor' | 'bilderPerSekund'
  | 'bild' | 'utsnitt' | 'genomskinlighet' | 'handbyte' | 'slappruta'> & { readonly dealer: string; /** Sökvägar i det publika lagret. */ readonly film: string; readonly spar: string | null };
export function sparaFilmdealerversion(tx: Tx, ny: {
  dealerId: string; version: number; schema: { id: string; version: number };
  klipp: readonly { readonly klipp: Filmklipp; readonly film: string; readonly spar: string }[];
}): Promise<'ny' | 'fanns'>;
export function godkannFilmdealerversion(tx: Tx, val: { dealerId: string; version: number; av: string }): Promise<void>;
/** Förvalen i varje filmdealers högsta godkända version. Inte spärrade, underkända eller borttagna filer, eller en raderad persons. */
export function lasFilmdealrarnasKlipp(db: Las): Promise<readonly Dealerklipp[]>;

// @scout/innehall-scener/lagring (nytt). Kräver en godkänd version med minst ett klipp, och varje film i det publika lagret
export function frysFilm(tx: Tx, scen: Scendelar & { filmdealer: { id: string; version: number }; schema: { id: string; version: number } }): Promise<'ny' | 'fanns'>;

// @scout/visning-scen3d (nytt, en rad sist i index.ts)
export type Filmrorelse = { readonly klipp: Filmklipp; readonly rutor: number; readonly spar: readonly (Fyrhorning | null)[]; readonly slappruta: number | null };
export type Filmdealerled = Omit<Dockled, 'bakning' | 'kast'> & { readonly film: Filmrorelse | null };
export type Filmdealer = Pick<Docka, 'stall' | 'ruta' | 'rutor' | 'stang'> & { spela(led: readonly Filmdealerled[], val?: { readonly bord?: Bordsbild; klar?(): void }): void };
export function skapaFilmdealer(val: { scen: Pick<Uppspelare, 'film' | 'lagg'>; huvud: () => Filmhuvud; efter: (ms: number, gor: () => void) => () => void }): Filmdealer;
```

Studion får inställningen `FILMFILER`: en väg på den egna adressen. Utan den används `FILVARD`, och utan båda är filmdealern utan klipp.

## 4. Prov

Flyttade ur de gamla repona: 0 fall. **S** = ska ses falla en gång.

| Fil | Nytt | Fall |
|---|---|---:|
| `prov/klick/startat/film/filma-dockan.test.ts` (FFmpeg) | Påhittade rutor: fyra klipp vars ändar är tagningens rutor, och snitt och uppgifter som går genom proven i `innehall/filmklipp`. **S** Två körningar ger samma avtryck. **S** Ett avbrott och ett fel i ritningen lämnar ingen mapp, och den förra är orörd. Med Chrome och provdockan, tre rutor: dealern syns, hörnet är genomskinligt, och kortet i handen är ett hål. **S** Ctrl+C till kommandot som egen process: varken den halva eller den tillfälliga mappen ligger kvar | 5 |
| `innehall/filmklipp/prov/maskbild.test.ts` | Täckningen tillbaka genom ytans kurva, och färgen ryms i den | 2 |
| `tjanster/dealerworker/jobb/filmdealern.test.ts` (databas) | In två gånger: samma rader. **S** En annan film på samma version nekas, och inget ändras. Utan dockans rörelser väntar den. **S** Filmscenen är låst, och `provaScen` nekar den ännu. | 4 |
| `visning/scen3d/prov/filmdealer.test.ts` | Kort med och utan film i planens ordning. **S** Ett huvud som aldrig visar en ruta: samma kort på samma plats, och klart. `stall` till slutet | 3 |
| `4-gra-studio/prov/filmhanden.test.ts` | **S** Alla tolv händer med filmen hel, borta, trasig och hängande: samma kort och utfall som utan film. Byte av dealer stoppar handen. Meningarna om vilka kort som har film | 4 |
| `prov/klick/startat/studion/film-hand.ts`, ett eget fall i `gra-studion.test.ts` | En filmdealer med en fil som inte går att spela: handen blir klar på 390 punkter, och `data-kort` och `data-hand` stämmer. Omkring 14 sekunder, med en egen sidladdning: ihop med dockans hand tog flödet över 30 | 1 |

`handen.test.ts` står orörd och ska vara grön. Ur `hel-hand.ts` och `klicka-kort.ts` är valet av hand och öppningen av sidan utbrutna, så att båda fallen delar dem. Saknas FFmpeg eller Chrome lokalt hoppar filmprovet över och säger det. I CI blir det rött.

## 5. Beroenden och gränser

- `tjanster/dealerworker` och `prov/klick` får `@scout/innehall-filmklipp`. Nya rader i `exports`: `./filma`, `./maskbild`, `./inspelning`. Låsfilen blir som `npm install --ignore-scripts --no-audit --no-fund` lämnar den.
- `granser.json`: ingen rad. Dealerworkern får redan läsa `innehall`, och webbläsaren når den aldrig: den som ritar skickas in.

**Till ledaren**

- **Före 6.4-3:** `playwright-core` och `esbuild` finns bara i `prov/klick`. Ska jobbet rita i dealerworkern behövs de där, i en egen PR. Därför ligger kommandot i `prov/klick` så länge.
- **`innehall/scener/lagring.ts`** ändras också av *spara scenen*. Här: `frys` tar slaget och filmdealerns två kolumner, och `frysFilm` står direkt efter `frysDocka`. Varje rad står i kvittot.
- **`lasAllaScener`** utelämnar scener med en filmdealer. 5.2 PR 7 tar bort undantaget när en film går att lägga ut.
- **Filmdealerns status** blir kvar som utkast. Den ägs av `innehall/dockor`, och 5.2 PR 7 behöver en dörr som gör henne klar.
- **Till molnet senare:** fyra filmer och fyra kortspår, publika, och tagningen, privat. Kvittot säger namn och uppmätta MB.
- **Delade filer som ändras:** låsfilen, tre `package.json`, `scen3d/index.ts`, `filer.ts` och `miljo.test.ts` i studion, startprogrammets flaggor, och raden i klickprovet.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `filmningen` | `dealerworker/filma`, `maskbild.ts`, `inspelning.ts`, kommandot och sidan, alla `package.json`, låsfilen, `filmklipp/LAS-MIG.md` | Beroendena, `exports`, typerna och `lasFilmmapp` i `mapp.ts` |
| `innehallet` | `filmklipp/lagring.ts`, `innehall/scener`, startinnehållet, startprogrammet, `LAS-MIG.md` i `dealerworker`, `scener` och `prov/klick` | Typen `Dealerklipp` och signaturen för `lasFilmdealrarnasKlipp` |
| `handen` | `scen3d/filmdealer.ts` och `index.ts`, steg 4, `filer.ts`, texterna, klicksteget, `LAS-MIG.md` i `scen3d` och `ytor/studio` | `filmdealer.ts` mot ett påhittat huvud och en påhittad klocka |

De två andra läser dörrarna som står först hos sin granne. Behörighet och låsta versioner ligger i `innehallet`, omkring 550 rader med prov, och granskas för sig.
