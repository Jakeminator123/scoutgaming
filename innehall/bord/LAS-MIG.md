# Bordet

Måtten för spelbordet, var korten ligger, och formatet för bordets utseende och tillbehör. Allt utom `lagring.ts` är data och ren räkning och går att läsa i webbläsaren.

| Fil | Gör |
|---|---|
| `format.ts` | Typerna. Säger också åt vilket håll x, y och z går, och vad bordets 3D-fil ska uppfylla |
| `matt.ts` | Bordets och kamerans tal, i meter och grader |
| `geometri.ts` | Kortets hörn, om två kort krockar, det som står i vägen, skons mynning, slaskens mitt, mittlinjen, och en punkt på bordet till bild och tillbaka |
| `platser.ts` | Var varje kort ligger, till exempel `P2H1C1` |
| `kontroll.ts` | Prövar ett bord, ett tillbehör och bordets 3D-fil (`provaBordsfilen`). En tom lista betyder godkänt. `HOGSTA_BORDSFIL` är filens största storlek. `provaBordsmatt` säger om korten hamnar rätt på ett eget bord, se [Ett eget bord](#ett-eget-bord) |
| `filtar.ts` | De fyra borden som alltid finns: Grafit, Casinogrön, Vinröd och Nattblå. Grafit är förvalet |
| `lagring.ts` | Sparar ett bord och ett tillbehör i databasen, och sparar och läser utvecklarens egna bord. Bara för servern |
| `ta-in.ts` | Läser talen ur en kopia av games och visar vad som skiljer |
| `delade-hander.ts` | Söker platser för hand 3 och 4. Körs bara av `ta-in.ts` |

## Måtten beror inte på någon docka

De hör till bordet och kameran. Dockans mått, händer och längd ligger i riggens eget format med egen version. En ny docka eller rigg ändrar därför ingenting här. Lägg aldrig in en persons eller en dockas mått i `matt.ts`.

## Ett eget bord

I studions steg 4 provar utvecklaren en egen 3D-fil för bordet. `matBord` i [scenen](../../visning/scen3d/LAS-MIG.md#det-egna-bordet) mäter ytans höjd i `BORDSPUNKTER`, där kort, ringar, sko och slask ligger, och `provaBordsmatt` säger varför korten hamnar fel. Kortens platser står i `platser.ts` och ändras aldrig av en fil: det är bordet som flyttas dit korten är.

| Brist | När |
|---|---|
| `storlek` | Smalare än 1 m eller bredare än 3 m. Då är filen nog i centimeter, och inget annat prövas |
| `plats` | Bordet täcker fler punkter när det flyttas dit korten är |
| `hojd` | Ytan ligger mer än 0,2 mm över höjden 0, där den täcker korten, eller mer än 3 mm under |
| `for-litet` | Någon punkt saknar bord, också när det är flyttat |
| `ojamnt` | En punkt ligger så mycket över eller under de andra, till exempel när kort, sko eller slask redan ligger på bordet i filen |

Gränserna 1 m, 3 m och 3 mm är skattade. Vad filen ska uppfylla för att sparas står vid `Bordsmaterial` i `format.ts`, och det prövas inte här.

## Lagringen

- `sparaBord` skriver bordet med måtten ur `MATT`, och `sparaTillbehor` en sko, en slask eller en stol med kamerorna den är gjord för. Rollen är `studio`, och den som anropar äger transaktionen.
- `fil` är 3D-filens id i `studio.assets`. Utan fil ritar koden bordet eller tillbehöret. Filen är låst tills raden är sparad, och en raderad fil ger `saknas` (404).
- Id:t är ett uuid. De korta id:na i `filtar.ts` räknas om av den som lägger in dem.
- Samma innehåll en gång till ger `fanns`. En sparad rad ändras aldrig: annat innehåll på samma id ger `inaktuell` (409).
- Måtten räknas som innehåll. Ändras `MATT` behöver borden nya id:n i databasen.
- En brist, och en form som `MATT` inte har mått för, ger `ogiltigt` (422) innan databasen får en fråga.

## Utvecklarens egna bord

- `sparaEgetBord` sparar ett bord åt kontot `skapadAv`, med 3D-fil eller utan. Samma bord från samma konto ger `fanns`. Ett annat fält, en annan fil eller ett annat konto på samma id ger `inaktuell`.
- Id:t är ett slumpat uuid (version 4). Startinnehållets är uträknade (version 8). Kunde ett eget bord ta ett sådant id hade andras scener fått dess fil.
- Filen ligger i det publika lagret och är högst `HOGSTA_BORDSFIL` byte enligt registret. Annars `ogiltigt`.
- `provaBordsfilen` prövar det som den som läser filen har räknat ut: materialens namn, om filten har en egen färgbild och antalet byte. Den läser ingen fil själv och prövar inte måtten. Meningarna bär aldrig ett namn ur filen.
- `harEgetBord` är läsningen till `redan` i `skyddad()`. Den är sann bara för kontots egen rad med samma fält och samma avtryck (`sha256`) på filen. Filens id jämförs aldrig, för det är nytt vid varje försök.
- `lasSparatBord` ger bordet och dess fil, och `'borttagen'` när filen är raderad. Den ger null när raden inte finns eller har en annan form eller andra mått än `MATT`.
- Bara `sparaEgetBord` och `harEgetBord` nämner kolumnen `created_by`, som kom med databasfil 073. De andra fungerar också i en databas utan den.

Proven använder bara `@scout/prov-databas`. `@scout/prov-fixtur` läser bordet och hade gett en cirkel. De körs med `node prov/databas/kor.ts innehall/bord`.

## Ta in talen på nytt

1. Kör `node innehall/bord/ta-in.ts <mapp med games>` från repots rot. Kommandot säger vilka tal som skiljer.
2. Bordets och kamerans tal ändras för hand i `matt.ts` och i `prov/matt.test.ts`. Höj `version` och skriv den nya källan i kommentaren längst upp i `matt.ts`.
3. Kör kommandot igen med `--skriv`. Då skrivs kortens platser om i `platser.ts`.
4. Kör `node verktyg/prov.ts innehall`.

Källan har personnamn i nycklar och kommentarer. Skriv aldrig av dem hit. Från källan kommer bara tal och versionens ord, som ska vara `giv-` och ett nummer. Allt annat stoppar kommandot.

Kommandot kör källans kod i en tillfällig kopia. Koden får bara läsa kopian: den kan inte skriva, läsa något annat på datorn eller starta program.
