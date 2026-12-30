# PR 1: bordet i 3D på provsidan

**Slutsats:** omkring 1 450 rader med prov (skattat), i fyra delar. Inget nytt yttre beroende och ingen ändring i `granser.json`. Bordets 3D-fil skrivs av ett kommando ur casinos färdiga bord och ligger aldrig i Git. Utan filen visas provbordet från F3, så att proven går på alla datorer. Bord och bakgrund är två skilda indata som byts utan att scenen byggs om.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `visning/scen3d/index.ts` | Dörren `skapaUppspelare`: sätter ihop scen, bord och bakgrund | 100 | A |
| `visning/scen3d/typer.ts` | Dörrens typer, och de få av webbläsarens typer som koden behöver | 80 | A |
| `visning/scen3d/scen.ts` | Ritaren, kameran ur `MATT.kamera`, tre nivåer, tappad grafik, städning. Ritar när något har ändrats, inte i en slinga | 130 | A |
| `visning/scen3d/platser.ts` | Ren räkning: bildens utsnitt för ytans mått, och punkt på bordet till punkt på skärmen | 55 | A |
| `visning/scen3d/bord.ts` | Läser 3D-filen, färgar filt och trä, lägger trycket | 75 | B |
| `visning/scen3d/tryck.ts` | Trycket på filten: bågtexten och sju ringar ur `MATT.ringar`, i bordets tryckfärg | 80 | B |
| `innehall/bord/filtar.ts` | Fyra bord: Grafit, Casinogrön, Vinröd, Nattblå | 20 | B |
| `innehall/bord/format.ts` | Typen `Bordsmaterial` och vad 3D-filen ska uppfylla | 12 | B |
| `tjanster/dealerworker/jobb/latt-bord.ts` | Kommandot som gör casinos bord lätt, och kontrollen av filen mot `MATT` | 140 | B |
| `visning/scen3d/bakgrund.ts` | Byter bakgrund. En ren färg visas exakt, utan golv | 40 | C |
| `visning/scen3d/studio.ts` | Den grå studion: lampor, omgivningsljus, mörk fond, golv som tonar ut | 95 | C |
| `innehall/bakgrunder/fasta.ts` | *Grön* (`#00b140`) och *Studio*, färdiga poster | 15 | C |
| `prov/klick/sida/bordet.ts` | Scenen Bordet på provsidan | 70 | D |
| `prov/klick/sida/{lista,start,mall}.ts`, `kontrakt.ts`, `provsida.ts` | Bordet först i listan, egen färg, `--filer <mapp>` och `--port <nr>` | 90 | D |
| `package.json`, `LAS-MIG.md` i berörda paket | `tjanster/dealerworker` är nytt | 100 | A, B, C, D |
| Prov | Avsnitt 4 | 350 | Alla |

**Avgöranden**

1. **Källan är casinos färdiga bord** (`dockan/bygge/modeller/bord/standardbord_live.glb`, 35 MB, 18 199 trianglar). Mätt i filen: filtens kanter ligger på samma mått som `MATT`. Bilderna är CC0. Telefonprovet hade samma bord på omkring 1 MB.
2. **Kommandot tar bort** kort, sko, slask, markeringar och allt på dem. Det flyttar bordet till bordets koordinater (filten på y = 0), slår ihop till ett nät per material och tar bort filtens färgbild, eftersom färgen kommer ur `Bord.filt`. Bilderna blir WebP på högst 1024 punkter. Högst 1,5 MB. Lädret blir mörkt och listen lime, som i casinos entré.
3. **Dörren tar en rityta (`canvas`), inte ett element.** Provsidan och React har en egen yta, och filmen blir en bild i samma yta. `Bord` har ingen filadress, så den skickas in bredvid tills databasfilen `060` ger den en.
4. **Storlek och pixeltäthet** sätts bara när bredd, höjd eller `devicePixelRatio` har ändrats.
5. **Ljuset är studions för båda bakgrunderna.** `ljus` är `null` för färg och studio.
6. **Bågtexten** säger *Blackjack betalar 3 till 2* och *Dealern stannar på 17*. Det stämmer med `spel/blackjack/karna/runda.ts`. Scenen får inte läsa spelet, så texten står i `tryck.ts` med en kommentar om det.

**Lämnas till en senare leverans**

| Vad | Till |
|---|---|
| Rum och platt bild. `bytBakgrund` svarar med ett fel i klartext och behåller den förra | 3b, när bilderna finns |
| Sko, slask, stol och ett helt grönt bord | 3b |
| Valet Dator, Telefon, Enkel på sidan. Sidan tar *telefon* på en smal skärm, annars *dator*. *Enkel* finns som nivå | 2 |
| `forbered`, `spela`, `kort`, `lagg`, `avbryt`, `paus` och `farger` i dörren. De läggs till när de gör något | 2, 2b, 4 |
| Kort och marker. `prov/klick/sida/provdockan.ts` rörs inte | 2b, 2 |

**Blir det över 1 500 rader:** `tjanster/dealerworker` (omkring 280 rader med prov) blir en egen PR efter den här. Provbordet visas till dess.

## 2. Det ägaren kan se

```
node tjanster/dealerworker/jobb/latt-bord.ts <casinos standardbord_live.glb> <mapp utanför repot>
node prov/klick/provsida.ts --filer <samma mapp>
```

Adressen skrivs ut. Sidan öppnar på **Bordet**: det breda bordet med läderkant, sett från spelarnas sida. Det går att klicka på fyra filtar, på *Grön* och *Studio*, och att välja en egen färg. Valen ligger i adressen. Med `--telefon` öppnas samma sida på en telefon i samma nät. Utan `--filer` står det på sidan att ett enkelt provbord visas.

## 3. Dörrar

```ts
// @scout/visning-scen3d. Allt i meter i bordets koordinater, och skärmen i CSS-punkter.
export type Niva = 'dator' | 'telefon' | 'enkel';                    // enkel: utan skugga, en punkt per punkt
export type Rityta = { readonly clientWidth: number; readonly clientHeight: number; /* det av canvas som används */ };
export type Platspunkt = { readonly plats: Plats; readonly x: number; readonly y: number };
export function skapaUppspelare(val: {
  yta: Rityta; scen: Bordsscen; filer: { readonly bord: string }; niva: Niva; fel(orsak: string): void;
}): Uppspelare;
export type Uppspelare = {
  readonly klar: Promise<void>;                                      // bord och bakgrund syns. Nekas om bordet inte går att läsa
  bytBord(bord: Bord): void;                                         // samma form som måtten, annars ett fel
  bytBakgrund(bakgrund: Bakgrundsvisning): void;
  vidPlatser(cb: (platser: readonly Platspunkt[]) => void): () => void; // ringarna nu, och varje gång ytan ändrar storlek
  rita(): void;                                                      // ritar en gång till, för den som läser en bildpunkt
  minne(): number;                                                   // nät, bilder och program. Noll efter stang()
  stang(): void;
};

// Inne i visning/scen3d. Del A skriver typerna, B och C koden.
export type Scendel = { slapp(): void };
export function laddaBord(scen: Scene, adress: string, bord: Bord): Promise<Scendel & { byt(bord: Bord): void }>;
export function skapaStudio(ritare: WebGLRenderer, scen: Scene, skugga: number): Scendel & { visa(pa: boolean): void }; // fond och golv
export function skapaBakgrund(scen: Scene, studio: { visa(pa: boolean): void }): { byt(v: Bakgrundsvisning): void };
export function utsnitt(yta: { bredd: number; hojd: number }, k: Kamera): { synfalt: number; skala: number };
export function tillSkarm(p: Punkt, yta: { bredd: number; hojd: number }, k: Kamera): { x: number; y: number } | null;

// @scout/innehall-bord/format och ./filtar, @scout/innehall-bakgrunder/fasta
export type Bordsmaterial = 'filt' | 'lader' | 'tra' | 'massing';    // materialens namn i bordets 3D-fil. Bara filt krävs
export const BORDEN: readonly [Bord, ...Bord[]];                     // förvalet först
export const FASTA: readonly [Bakgrund, ...Bakgrund[]];              // Grön först, sedan Studio

// prov/klick/kontrakt.ts. Ett val kan också ta en egen färg, skriven som #1a7f4b i adressen.
export type Provval = { /* som i dag */ egenFarg?: string };         // knappens text
```

`tjanster/dealerworker` har `exports: {}`. `prov/klick/provsida.ts` lämnar ut `<mapp>/bord.glb` på den fasta adressen `/bord.glb`, och provbordet där när filen saknas. Inget filnamn läses ur en adress.

## 4. Prov

Tre fall flyttas ur casino och skrivs om, omkring 17 är nya.

| Prov | Källa | Faller när |
|---|---|---|
| three-kameran och `tillSkarm` ger samma punkt inom 0,01 punkt, för 7 ringar och tre former på ytan | casino `scenen/tester/grannvyn` 1 | Lutning, vridning eller tecken är fel |
| Filten täcker `MATT.filt` och inget mer, och ligger på y = 0 | casino `scenen/tester/bordet` 1 | Bordet är flyttat |
| Läderkantens topp syns på rad 400 till 405 av 720 mitt på bordet | casino `scenen/tester/bordet` 1 | Kanten är för hög. Den skulle skymma dealern |
| Alla sju ringar syns på 390 × 844, 390 × 430 och 1280 × 800 | Ny | Telefonen beskär en plats |
| `latt-bord` på ett litet bord skrivet i provet: rätt material, inga kort eller sko kvar, en färglös filt, rätt läge. En källa utan filt eller med fel mått nekas | Ny | Verktyget släpper igenom fel fil |
| De fyra borden och de två bakgrunderna godkänns av `provaBord` och `provaBakgrund`, med olika id och färg | Ny | En färg är felskriven |
| Rum och platt bild ger ett fel i klartext, och bakgrunden är kvar | Ny | Scenen blir svart |
| Provsidan: `--filer` lämnar ut bara `bord.glb`, sidan säger när provbordet visas, egen färg följer med i adressen, `#xyz` ger förvalet och en rad | Ny | En annan fil går att nå |
| **I Chrome:** varje filt ger olika färg på en känd punkt på filten | Ny | Färgen når inte materialet |
| **I Chrome:** *Grön* och en egen färg ger exakt den färgen i hörnet (högst 2 av 255 fel). *Studio* ger golv | Ny | Tonkurvan bleker färgen |
| **I Chrome:** byt bord och bakgrund och byt tillbaka. Samma bild och samma `minne()` | Ny | Scenen byggs om, eller något läcker |
| **I Chrome:** fem ritningar sätter aldrig ytans storlek, ett nytt fönster sätter den | Ny | Storleken sätts varje gång |

De färdiga proven av sidan (starta, stänga, starta igen, 390 punkter, tom konsol) går genom listan och prövar bordet utan ny kod. Två rader i `provsida.test.ts` ändras, eftersom Bordet blir första scenen. Den riktiga filen prövas av kommandot självt, och talen skrivs i kvittot: storlek, trianglar, ritanrop och bilder i minnet.

## 5. Beroenden och `granser.json`

Inget nytt yttre beroende och inga ändrade versioner. `granser.json` ändras inte: visningen får redan läsa innehållet, och `prov/klick` ligger utanför lagren.

| Paket | Nya rader |
|---|---|
| `visning/scen3d` | `@scout/innehall-bakgrunder`, `@scout/innehall-bord`, `@scout/innehall-scener` |
| `tjanster/dealerworker` (nytt) | `@scout/innehall-bord`, och `@gltf-transform/{core,extensions,functions}` 4.5.1, `meshoptimizer` 1.3.0, `sharp` 0.35.6, som redan står i låsfilen |
| `prov/klick` | Utvecklingsberoenden: `@scout/visning-scen3d`, `@scout/innehall-bord`, `@scout/innehall-bakgrunder` |

`package-lock.json` får bara raderna för de här paketen. Bara del A kör `npm install`.

**Till ledaren**

- `visning/scen3d` och `prov/klick/sida` bör stå i `exclude` i rotens `tsconfig.json` med egna inställningar. Då försvinner de handskrivna webbtyperna. Det är en egen liten PR, och den behövs senast före 5.0 PR 4, när React använder dörren.
- Webbläsarproven tar själva en port från 4410 till 4419 (F3). `--port` finns för den som tittar för hand och ska hålla sig till andra portar.
- CI kör inte webbläsarproven förrän F12 är inne. De körs på utvecklarens dator, och kvittot säger utfallet.
- Bågtexten är på svenska och en del av bilden. Språkvalet i 5.2 behöver ett beslut om den.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| A: scenens grund | `visning/scen3d/{package.json,LAS-MIG.md,index.ts,typer.ts,scen.ts,platser.ts}`, `visning/scen3d/prov/platser.test.ts`, `package-lock.json`, och `package.json` i `innehall/bord`, `innehall/bakgrunder`, `prov/klick` och `tjanster/dealerworker` | Inget. Skriver **först av allt** alla `package.json`, låsfilen och `typer.ts` |
| B: bordet | `tjanster/dealerworker/{LAS-MIG.md,jobb}`, `visning/scen3d/{bord,tryck}.ts`, `innehall/bord/{format.ts,filtar.ts,LAS-MIG.md,prov/filtar.test.ts}` | A:s första steg |
| C: bakgrunderna | `visning/scen3d/{bakgrund,studio}.ts`, `visning/scen3d/prov/bakgrund.test.ts`, `innehall/bakgrunder/{fasta.ts,LAS-MIG.md,prov/fasta.test.ts}` | A:s första steg |
| D: provsidan | `prov/klick`, utom `package.json` och `sida/provdockan.ts` | A:s första steg. Webbläsarproven körs klart när A, B och C är inne |
