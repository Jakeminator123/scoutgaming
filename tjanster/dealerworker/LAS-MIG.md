# Dealerworkern

Jobb som gör filer och rader till scenen. Än så länge finns två kommandon, som körs för hand på den egna datorn. Inget annat paket når något härifrån: `exports` är tom.

| Fil | Gör |
|---|---|
| `jobb/latt-bord.ts` | Gör bordets 3D-fil lätt nog för en telefon och prövar den mot måtten |
| `jobb/startinnehall.ts` | Lägger in det som ska finnas från början: borden, bakgrunderna med rummen, och en låst stillbildsscen |
| `jobb/startinnehall/` | En fil per slag. `id.ts` ger de fasta id:na och `rad.ts` raderna som skrivs ut |

## Bordets fil

```
node tjanster/dealerworker/jobb/latt-bord.ts <casinos standardbord_live.glb> <mapp utanför repot>
node prov/klick/provsida.ts --filer <samma mapp>
```

Det första kommandot skriver `bord.glb` i mappen och säger hur tung den blev. Det andra visar bordet.

- Bara delar som heter `bord_` i källan följer med. Kort, sko, slask och markeringar faller bort.
- Delarna flyttas till bordets koordinater och slås ihop till ett nät per material: `filt`, `lader`, `tra` och `massing`. Vad filen ska uppfylla står vid `Bordsmaterial` i `innehall/bord/format.ts`.
- Filten vänds uppåt och tappar sin färgbild. Färgen kommer ur bordet som visas. Lädret blir mörkt och listen lime.
- En fil som inte stämmer med `MATT` skrivs aldrig. Kommandot säger då vad som är fel. Rätta källan eller kommandot, inte kontrollen.
- Högst 1,5 MB, och bilder i WebP på högst 1024 punkter.

3D-filer läggs aldrig i Git. Kommandot vägrar skriva i repot.

## Startinnehållet

```
node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id> --bilder <mapp med rummens bilder>
```

| Miljövariabel | Är |
|---|---|
| `SCOUT_STUDIO_ADRESS` | Databasens adress med rollen `studio`. Skrivs aldrig ut |
| `NODE_EXTRA_CA_CERTS` | Databasens certifikat. Node läser den själv |
| `SCOUT_RUMSBILDER` | Mappen med rummens bilder, när `--bilder` inte är skrivet |

- **Bara den egna datorn.** Kommandot nekar en annan värd än `localhost` och `127.0.0.1`, en annan roll än `studio`, `production` och en filmapp i repot.
- **Svaret är en rad per sak:** *inlagd*, *fanns redan* eller *saknas* med skälet. Ett rum som saknas är inget fel, och resten läggs in.
- **Kör det hur många gånger som helst.** Id:na är fasta. En fil som är borta eller trasig skrivs på nytt. En borttagen bild kommer aldrig tillbaka.
- **Annat innehåll på samma id stoppar kommandot.** Det gäller också rummets bild: ett nytt avtryck i listan är annat innehåll. Ändra aldrig en rad som redan är inlagd. Ett ändrat bord eller rum får ett nytt id i sin lista, och en ändrad startscen en ny version.
- En bild måste ha samma avtryck som i `innehall/bakgrunder/rummen.ts`. Annars gäller inte källan och licensen.
- Filen skrivs före raden. Är rummet bredare än 2048 punkter görs också en bild för telefonen.
- Ett nytt slag får en egen fil i `jobb/startinnehall/` och en rad i `laggInStartinnehall`.
- Kommandot tilldelar ingen scen och lägger inte ut något spel. Vägen dit provas i `innehall/scener/prov/hela-vagen.test.ts`.
