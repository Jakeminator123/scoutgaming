# Dealerworkern

Jobb som gör filer och rader till scenen. Än så länge finns två kommandon, som körs för hand på den egna datorn, och det som jobben startar program med. `exports` har en dörr, `./film/ffmpeg`, och den läses utifrån bara av proven i `prov/klick`.

| Fil | Gör |
|---|---|
| `jobb/latt-bord.ts` | Gör bordets 3D-fil lätt nog för en telefon och prövar den mot måtten |
| `jobb/startinnehall.ts` | Lägger in det som ska finnas från början: borden, bakgrunderna med rummen, och en låst stillbildsscen |
| `jobb/startinnehall/` | En fil per slag. `id.ts` ger de fasta id:na och `rad.ts` raderna som skrivs ut |
| `steg.ts` | Startar ett program: ren miljö, tidsgräns, avbrott och data genom rör |
| `film/ffmpeg.ts` | Läser en films uppgifter och rutor med FFmpeg, och skriver en film av rutor |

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

## Starta ett program

Alla program startas med `korProgram`, `textUr` eller `raderUr` i `steg.ts`, aldrig med `spawn` direkt.

- **Miljön är tom** så när som på det programmet behöver för att starta. Workerns adresser och nycklar följer inte med. Behöver programmet något mer skrivs det i `miljo`.
- **`mapp` är jobbets egen mapp.** Den är också programmets hemmapp och dess plats för tillfälliga filer, så att allt försvinner med jobbet.
- **`tid` skrivs alltid ut.** Tar tiden slut, eller avbryts jobbet, dödas programmet och allt det har startat.
- **`textUr` är för korta svar,** högst 1 MB. Växer svaret med filen tar du `raderUr`: den ger en rad i taget, och du skriver själv ut taket. Över taket är skälet `for_manga_rader`.
- **Ett fel är ett `Stegfel`** med ett skäl. `logg` är det sista programmet skrev. Där kan filnamn stå: spara det aldrig i databasen.

## Filmer

| Funktion | Gör |
|---|---|
| `lasFilm` | Mått som filmen visas, antalet rutor, takten, om den är jämn, och om filmen har ljud. Läser hela filmen |
| `medRutor` | Ger rutorna från och med den första till och med den sista, räknat från 0. En bit är en ruta |
| `skrivFilm` | Skriver en H.264-film av rutor, utan ljud och utan uppgifter ur källan |

- **Rutor räknas, aldrig sekunder.** Därför stämmer de också i en film med ojämn takt. En ruta långt in tar längre tid att nå.
- **`lasFilm` tar långa filmer,** upp till omkring sju timmar med 60 rutor per sekund.
- **`medRutor` skalar** till det mått du ger. Ta måtten ur `lasFilm`, så blir det filmens egna.
- **Kommer det färre rutor kastar strömmen,** innan mottagaren är klar. Skriv därför alltid resultatet inne i `gor`.
- **Bara MP4, MOV, MKV och WebM från disken.** En spellista nekas, vad den än heter.
- **`skrivFilm` ger filen dess namn sist.** Finns filen är den hel.
- **Flaggorna ska finnas i både FFmpeg 6.1 och 9.0.** CI har 6.1.1. Proven ligger i `prov/klick/startat/film` och kräver `ffmpeg` och `ffprobe` på datorn.
