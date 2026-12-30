# PR 3b: grå studion

**Slutsats:** omkring 1 450 rader med prov (skattat), i tre delar. Steg 4 i studion visar bordet i 3D, och man byter bakgrund, bord, sko och slask. Valen står i adressen, så en länk ger samma scen. Ingen databasfil, inget yttre beroende, ingen ändring i `granser.json`. Dealern visas inte än, och sidan säger det.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `visning/scen3d/rum.ts`, `bakgrund.ts` | Rummet runt bordet: vridning, spegling, horisont, oskärpa, ljusstyrka | 150 | A |
| `visning/scen3d/tillbehor.ts`, `tillbehorslista.ts` | Skon och slasken efter måtten i `MATT`, två utseenden var | 150 | A |
| `visning/scen3d/index.ts`, `typer.ts`, `package.json`, `LAS-MIG.md` | Dörrarna i avsnitt 3, sist i sina listor | 50 | A |
| `ytor/studio/app/(studion)/4-gra-studio/page.tsx`, `gra-studio.tsx` | Sidan med sina sju platser | 110 | B |
| samma mapp: `valj.tsx`, `lagg-till.tsx`, `scen.tsx` | Välj, lägg till en färg, scenen | 230 | B |
| samma mapp: `spela.tsx`, `korten.tsx`, `rundan.tsx`, `prova-film.tsx`, `prova-docka.tsx` | Platserna som fylls senare, en kort rad var | 50 | B |
| `ytor/studio/valen.ts`, `utbud.ts`, `filer.ts` | Adressen, listorna, var filerna ligger. Ren kod | 130 | B |
| `ytor/studio/sidor.ts`, `proxy.ts`, `texter/`, `package.json`, `LAS-MIG.md`, låsfilen | Frågorna och 3D-regeln för just steg 4, orden | 90 | B |
| `prov/klick/startprogram/filerna.ts`, `studion.ts`, `start.ts` m.fl. | Bordets fil och rummens bilder på den egna datorn, och valfri port | 120 | C |
| Prov | Avsnitt 4 | 370 | Alla |

**Avgöranden**

1. **Listorna kommer ur koden, inte ur databasen.** Avvikelse från uppdraget: ingen dörr listar alla bakgrunder, bord och tillbehör med filadresser, och förplanen ger inte 3b någon dörr i `innehall`. `BORDEN`, `FASTA` och `RUMMEN` är samma listor som startinnehållet läggs in från. Dörren står i avsnitt 7.
2. **Adressen bär korta koder:** `?dealer=docka&bakgrund=venedig&bord=vinrod&sko=klar&slask=klar`. Egen färg är `farg-1a7f4b`. Okänt värde ger förvalet och samma rad varje gång, oavsett varför. Aldrig ett namn.
3. **Åtta rum visas,** resten under *Visa alla*. De två rummen utan bild (`UTAN_BILD`) är inte med. Sko och slask ligger under *Fler val*. Ljuset följer bakgrunden och är inget eget val.
4. **Lägg till:** färgen fungerar. För egen bild står det att den kommer, eftersom rutten hör till 6.3-F5.
5. **Saknas filerna säger sidan det.** `BORDSFIL` och `RUMSBILDER` är valfria och pekar på den egna adressen. Efter granskningen får `BORDSFIL` också ligga på lagrets värd, i `FILVARD`. Utan dem: "Bordet går inte att visa här än", och rummen går inte att välja.
6. **Ett rum som laddas länge stoppar ingenting.** Den förra bakgrunden ligger kvar, sista valet vinner, och en bild som inte går att läsa ger en rad.

**Lämnas:** egen bild (6.3-F5), eget bord, sko och slask (PR 7), dealern (PR 2), prova en film (4b), korten (5b), spela en hel hand (6b), spara (6.1-1), rummen på webben (dörren och F11), rummets ljus på bordet, platt bild, stol. Växlar raderna över 1 500 flyttas valet Dator, Telefon och Enkel till 5b.

## 2. Det ägaren ser

`node prov/klick/start.ts --filer <mapp med bord.glb> --bilder <mapp med rummens bilder>`. Logga in med Scoutkontot som skrivs ut, öppna *Utvecklare* och steg 4 (`/studio/4-gra-studio`). `bord.glb` görs med `tjanster/dealerworker/jobb/latt-bord.ts`.

- Byt rum, bord, sko och slask, och lägg till en egen färg. Bilden ändras direkt.
- *Kopiera länken*, öppna den i ett annat fönster där du är inloggad: samma scen.
- Utan de två flaggorna visas ett enkelt provbord och ritade provrum, och programmet skriver att det är så.

## 3. Dörrar

```ts
// visning/scen3d (ändras)
// Uppspelarval.filer: bakgrund är adressen till rummets bild när scenen börjar med ett rum.
readonly filer: { readonly bord: string; readonly bakgrund?: string };
// Färg och studio syns genast. Rum: klart när bilden syns, nekas med en mening som går att visa. Platt kastar som förut.
bytBakgrund(bakgrund: Bakgrundsvisning, bild?: string): Promise<void>;
// Ny. null tar bort båda. Utan anrop ritas inget, så film och provsida är oförändrade.
bytTillbehor(val: { readonly sko: Tillbehor; readonly slask: Tillbehor } | null): void;

// @scout/visning-scen3d/tillbehorslista (ny, ren kod). Första raden är förvalet.
export const SKOR: readonly Tillbehor[];
export const SLASKAR: readonly Tillbehor[];

// ytor/studio/valen.ts
export type Scenval = { dealer: string; bakgrund: string; bord: string; sko: string; slask: string };
export function lasValen(fraga: URLSearchParams, utbud: Utbud): { val: Scenval; okant: boolean };
export function skrivValen(val: Scenval): string;

// prov/klick/startprogram/filerna.ts
export function medFiler(vidare: RequestListener, filer: LokalaFiler): RequestListener;
```

En scen som börjar med ett rum visar studion tills bilden finns, och `klar` faller aldrig på bilden.

## 4. Prov

Flyttade fall: **0**. Casinos rum och sko har inga egna prov som passar. Nya, omkring 30 fall:

- **Scenen:** mitten bakom dealern, plus vrider in det som är till höger, spegling före vridning, horisonten. En sen bild ersätter inte ett senare val, en trasig lämnar den förra kvar. Skons och slaskens hörn mot `MATT`, två utseenden skiljer sig, allt minne lämnas.
- **Sidan:** valen fram och tillbaka, okänt värde, färgens form, inget namn i adressen. 3D-regeln och frågorna gäller bara steg 4. Källa och licens når inte webbläsaren.
- **Startprogrammet:** bara fasta adresser, `..` nekas, fel avtryck nekas, reservfilerna, flaggorna.
- **Klickprovet:** välj, ladda om, öppna länken som ett annat inloggat konto, okänt id, bara tangentbordet, 320 punkter brett, tom konsol. Ett konto utan utvecklarens vy får 403, också med frågor i adressen.

## 5. Beroenden

`ytor/studio` får `@scout/visning-scen3d`, `@scout/innehall-bakgrunder`, `@scout/innehall-bord` och `@scout/innehall-scener`. Alla finns i repot, och `granser.json` tillåter dem redan. Låsfilen ändras bara för dem.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `scenen` | `visning/scen3d` | Inget. Skriver dörrarna i avsnitt 3 först av allt |
| B `sidan` | `ytor/studio`, `package-lock.json` | A:s typer och `tillbehorslista.ts` |
| C `startprogrammet` | `prov/klick/start.ts` med prov, `prov/klick/startprogram`, `prov/klick/startat/sidan`, `prov/klick/LAS-MIG.md` | B:s namn på knappar och miljö, som står i uppdragen |

## 7. Till ledaren

1. **Dörr som saknas** i `innehall/scener/lagring.ts`, behövs före 6.1-1 och innan rummen syns på webben: `lasStudioval(db: Las, adress: Filadress): Promise<{ bakgrunder: readonly Bakgrundsval[]; bord: readonly { bord: Bord; fil: string | null }[]; skor: readonly Tillbehor[]; slaskar: readonly Tillbehor[] }>`.
2. **Tillbehörens utseende** har inget fält i databasen. Listan i `visning/scen3d` flyttar till `innehall/bord` när det finns.
3. **Länken tappar valen vid inloggning,** eftersom `ytor/webb/app/logga-in/tillbaka.ts` nekar studioadresser med fråga. Till dess säger sidan att mottagaren ska logga in först.
4. **Förhandsvisningens steg 4** ska strykas i `ytor/webb`, som inte är vår mapp.
5. **Dockspelaren (PR 2)** ändrar också `index.ts` och `typer.ts` i `visning/scen3d`. Den som går in sist slår ihop.
6. **`--port <nr>`** läggs i startprogrammet, eftersom portarna annars är fasta och led som kör samtidigt krockar.
