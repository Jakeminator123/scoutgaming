# F4: gränserna för scenen

**Slutsats:** en liten leverans, omkring 200 rader (skattat), i en del. `granser.json` får det nionde innehållsslaget, två förbud och en väntelista. Fem nya prov visar att förbuden fäller. Inget syns för ägaren. Regeln är provad i en tillfällig kopia utanför repot: förbuden fäller rätt fil, och väntelistan godtas av formkontrollen.

**Ändrat efter granskningen.** Planen nedan är som den skrevs. Fältet heter nu `nar_aldrig`, inte `aldrig_i_klient`. Dealerworkern står också där, så förbudet följs genom hela kedjan, och hela `spel` är stängt för den. Raderna som gäller står i `granser.json`, och skälen finns i historiken.

## 1. Innehåll

| Fil | Ändring |
|---|---|
| `granser.json` | Raderna i avsnitt 5 |
| `verktyg/granser.ts` | Fältet `aldrig_i_klient` i typen, och en kontroll under regel 7 som följer varje klient för sig. Omkring 15 rader |
| `verktyg/granser.test.ts` | Fem nya prov, omkring 110 rader |
| `verktyg/LAS-MIG.md` | Raden om `granser.ts`: också vad spelarens sidor aldrig når |
| `nystart/MALBILD.md` | Fyra ställen, se nedan. Förplanen lägger dem här |

**I målbilden:** trädet i avsnitt 2 ("Nio slag", och raden `filmklipp/` före `scener/`), regel 7 i avsnitt 4 (en mening om förbudet per klient), ordningen inne i `innehall/` (5 `filmklipp`, 6 `scener`) och raden i avsnitt 10 om film och GLB på samma schema. Den sista delas: samma händelser ger samma moment i `spel/blackjack/klient/prov`, och färdiga moment går genom båda uppspelarna i `visning/scen3d/prov`. Visningen får inte läsa `spel`.

**Lämnas med flit**

| Vad | Vem |
|---|---|
| Fyra tabellrader för film och tillbehör, och vem som får läsa dem | F6, i samma commit som databasfilen |
| `innehall/dockor/latt.ts` och `sharp` i `aldrig_i_webblasaren` | F10 |
| `grund/filer/pekare.ts` på samma ställe | PR 3a |
| Raderna för `ytor/*` | 5.0 PR 2 och 4 |
| Paketet `innehall/filmklipp` | PR 4. En mapp skapas med sin första riktiga fil |

## 2. Det ägaren kan se

Inget på en sida. På datorn, från repots rot:

- `npm run granser` är tyst och grön.
- `node verktyg/prov.ts verktyg` visar de fem nya proven vid namn.
- Ett brott säger till exempel: *innehall/rigg/figur/modell.ts får aldrig nå ytor/webb. Filen dras in av ytor/webb/app/page.tsx.*

## 3. Dörrar

`provaGranser` behåller sin signatur. Bara inställningens typ växer:

```ts
export type Installning = {
  // … som i dag
  aldrig_i_webblasaren: string[];
  /** Per mapp: det som mappens kod aldrig når, inte ens genom en annan fil. */
  aldrig_i_klient: Record<string, string[]>;
};
export function provaGranser(rot: string, installning: Installning, filer?: string[]): Brott[];
```

**All kod i mappen följs, inte bara filer med `'use client'`.** Annars finns ett hål: en serversida i webben kan visa en klientfil i `visning/scen3d`, och då börjar kedjan utanför `ytor/webb`. Webbens server behöver aldrig figurmodellen, så den hårdare regeln kostar inget. Prov räknas inte, och inte heller en import av bara typer.

## 4. Prov

Inget flyttas ur de gamla repona (0 fall). Alla fem är nya, ligger i `verktyg/granser.test.ts` och läser den riktiga `granser.json`. Stryks en rad där faller provet.

| # | Prov | Faller när |
|---:|---|---|
| 1 | Bordets klient och webben når figurmodellen och bakningen genom en delad fil: direkt import, `import()`, och en serversida som visar en klientfil. En import av bara typer går igenom | Spelaren får koden som räknar kroppen |
| 2 | Studion, webben och bordets klient når samma delade fil. Studion ensam får. De andra två fälls var för sig, också när filerna läses i omvänd ordning | Bara den första klienten följs |
| 3 | Dealerworkern läser konton, bolag, planbok, publicering, bordets lagring och `spel/*/spelbord`: sex importer och fem beroenden fälls. Databas, filer, innehåll, `kontrakt` och typen `Scenprov` genom `innehall/scener/kontroll` går igenom | Pengar eller konton följer med i containern |
| 4 | Nio slag där varje slag läser alla andra: av 72 par nekas 40, och svaret är exakt målbildens ordning | `filmklipp` hamnar på fel plats |
| 5 | `vantar` har en del per textrad, sorterad och utan dubbletter. En tom lista går igenom | Två PR:er krockar i onödan |

## 5. Beroenden och `granser.json`

Inget nytt beroende. `package-lock.json` ändras inte. Raderna ordagrant:

```json
"tjanster/dealerworker": {
  "laser_aldrig": ["grund/konton", "grund/bolag", "grund/planbok", "grund/publicering", "grund/spelbord", "spel/*/spelbord"]
},
"innehall/filmklipp": {
  "far_lasa": ["innehall/bord", "innehall/bakgrunder", "innehall/personer", "innehall/rorelser", "innehall/rigg", "innehall/dockor", "innehall/rorelsescheman"]
},
"aldrig_i_klient": {
  "spel/*/klient": ["innehall/rigg/figur", "innehall/rigg/baka.ts"],
  "ytor/webb": ["innehall/rigg/figur", "innehall/rigg/baka.ts"]
},
```

De två första står i `mappar`, efter `tjanster/spelserver` och före `innehall/scener`. Den tredje står efter `aldrig_i_webblasaren`. `innehall/scener` får redan läsa alla slag.

**`vantar`** får 36 rader: `format.ts`, `kontroll.ts`, `lagring.ts` och `prov` för `bakgrunder`, `bord`, `dockor`, `filmklipp`, `personer`, `rigg`, `rorelser`, `rorelsescheman` och `scener`. Raderna för `spel/blackjack` läggs in av etapp 4 steg 2, inte här.

## 6. Delar

En del, `granser`. Proven och regeln läser samma två filer, så en delning ger bara väntan.

## Till ledaren

1. **Etapp 4 steg 2 har också en rad för `tjanster/dealerworker`** (`grund/slump/kalla.ts`). Två rader med samma namn i JSON ger inget fel, den sista gäller. Slå ihop dem till en rad med sju förbud. Glöms det faller provet i den ena av leveranserna. Steg 2 lägger dessutom två rader i `vantar`. De ska stå sist, var för sig: `spel/blackjack/klient`, sedan `spel/blackjack/spelbord`.
2. F4 går inte in samtidigt som del 0 i ett steg i etapp 4 (`dorrar-5.md`, del 3).
3. **F9 stryker nio rader i `vantar`:** `format.ts`, `kontroll.ts` och `prov` för `bakgrunder`, `bord` och `scener`. Står de kvar blir formkontrollen röd (provat).
4. **F5:** förbudet gäller mappen `innehall/rigg/figur/`. Hjälpfiler om armbågar, fingrar och bordskontakt som läggs direkt i `innehall/rigg/` omfattas inte. Lägg dem i `figur/`. Förbudet nämner en plats och ingen docka, så en ny version av riggen kräver ingen ändring här.
5. **F10:** lägg inte bakningens versionsnummer i `baka.ts` om lagringen behöver det. Webben läser lagringen och skulle då fällas.
6. `dorrar-5.md` säger att dealerworkern inte läser "spel". Här stängs `spel/*/spelbord`, som i förplanen. `karna` stoppas av paketets dörr. `kontrakt` måste vara öppet om startinnehållet ska pröva scener, eftersom `provaScen` tar handlingar och tider (Bedömning). Ska också `klient` stängas är det ett ord till i raden.
7. Förbudet för dealerworkern gäller direkta importer och beroenden, som förplanen säger. Läser ett innehållsslag själv konton fälls det inte här.
8. Övriga ändringar i målbilden enligt `scenytan.md` avsnitt 9 (ordlistan, tabellerna, "låda" blir "slask") ingår inte.
9. `plan-5-1.md` har en ändring i raden om F9 som inte är sparad i Git. Den hör inte till F4 och ska inte följa med i commiten.
