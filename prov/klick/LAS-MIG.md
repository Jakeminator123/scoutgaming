# Allt på den egna datorn

Startprogrammet, provsidan, provdockan och de prov som behöver något startat. Paketet ligger utanför lagren, byggs aldrig av Vercel och följer aldrig med till spelaren. Därför är alla beroenden utvecklingsberoenden.

## Starta webben med en databas

```
npm ci
node prov/klick/start.ts
```

Efter någon minut skrivs adressen, oftast `http://localhost:4440`, ett användarnamn och ett lösenord ut. Stäng med Ctrl+C. Då försvinner allt i databasen. Med `--utan-bygge` startar det som redan är byggt.

| Adress | Då händer |
|---|---|
| `/` och `/visning` | Som på webben |
| `/api/halsa` | Säger `klar: true` |
| `/chef` | Skickar till *Inloggningen öppnar snart*, tills sidan för inloggning finns |
| `/shared-room/halsa` | Säger att bordets anslutning inte är startad |

- **Kontot:** `scout-prov`, för Scout, med chefens och utvecklarens vy. Lösenordet är nytt vid varje start och sparas ingenstans. Kontot för ett spelbolag kommer när bolagens kod finns.
- **Aldrig molnet:** databasen ligger alltid på den egna datorn. Programmet läser ingen adress ur miljön och nekar varje annan värd. Webben ärver inte heller något, och en lokal miljöfil kan inte koppla in spelservern.
- **Öppna på telefon går inte:** inloggningens kakor kräver https eller `localhost`.
- Webben och databasen är egna processer. Dör en av dem stängs allt med slutkod 1. Dödas startprogrammet städar de efter sig själva. Dödas databasens process står klustret kvar tills nästa start, som tar bort det.
- Databasen startas som en fil, `prov/databas/starta.ts`. Importera den aldrig, och lägg aldrig till `@scout/prov-databas` i `package.json`: då flyttas alla prov härifrån till databaskörningen, som saknar Chrome.
- Webben körs med Nexts anrop för en egen server, inte `next start`. Det tror att besökaren skrev in dess egen port, och då svarar webben 403 bakom fördelaren.

**En ny tjänst** läggs in i `startaAllt()` i `start.ts`: starta den, lägg dess `stang` i `attStanga` och dess port i `portar` under namnet i `services` i `vercel.json`. Reglerna läser fördelaren själv. En regel av ett slag den inte kan stoppar starten.

## Se provsidan

```
node prov/klick/provsida.ts
```

Adressen skrivs ut, oftast `http://127.0.0.1:4410`. Stäng med Ctrl+C.

| Flagga | Gör |
|---|---|
| `--telefon` | Sidan går också att öppna från en telefon i samma nät |
| `--filer <mapp>` | Visar bordets riktiga fil, `bord.glb` i mappen |
| `--port <nr>` | En bestämd port. Välj en annan än 4410 till 4419, som proven tar själva |

## Bordets fil

Bordets 3D-fil ligger aldrig i Git. Den skrivs av ett kommando till en mapp utanför repot, ur casinos färdiga bord:

```
node tjanster/dealerworker/jobb/latt-bord.ts <casinos standardbord_live.glb> <mapp utanför repot>
node prov/klick/provsida.ts --filer <samma mapp>
```

Sidan lämnar ut den på den fasta adressen `/bord.glb`. Inget annat i mappen går att nå. Filen läses varje gång, så ladda om sidan när den är gjord på nytt. Utan filen visas provbordet på samma adress, och sidan säger det.

## Scenen Bordet

- Valen kommer ur `BORDEN` i `@scout/innehall-bord/filtar` och `FASTA` i `@scout/innehall-bakgrunder/fasta`. En ny post där syns på sidan och prövas av sig själv.
- Ett val med `egenFarg` i `sida/lista.ts` tar också en färg, skriven som `#1a7f4b`. I adressen skrivs `#` som `%23`.
- En yta som är smalare än 600 punkter ritas på nivån *telefon*, annars *dator*.
- Bordet står still: det har en ruta, och `punkt()` ger ett fel. Proven når också `bytBord`, `bytBakgrund` och `vidPlatser`.

## Scenen Korten

- Samma bord, filt och bakgrund som Bordet, och samma uppstart: `sida/korten.ts` bygger på `sida/bordet.ts`.
- *Kort* väljer hur många som ligger ute, och *Visa* om de ligger, vänds eller samlas in. Alla val går att blanda.
- Scenen vet inget om tid. `korten.ts` räknar rutorna, 60 i sekunden, och lägger hela bilden med `lagg` när rutan är ny.
- `stall(ruta)` stannar rörelsen och ger alltid samma bild. Den som har valt mindre rörelse på sin enhet ser ruta 0.
- Proven lägger egna kort med `lagg`. Det stannar också rörelsen.
- Dealerns andra kort har inget motiv förrän det börjar vändas, som i spelet.

## Kör proven

| Kommando | Kör |
|---|---|
| `node verktyg/prov.ts` | Allt utom `prov/klick/startat`. Varken webbläsare eller startad webb behövs |
| `node verktyg/prov.ts prov/klick` | Hela paketet, också `startat/`. Kräver Chrome på datorn |
| `node verktyg/prov.ts prov/klick/startat` | Webbläsarproven, och `start.test.ts` som bygger webben och startar allt en gång |

Saknas Chrome faller webbläsarproven. De hoppas aldrig över.

## Var saker ligger

| Fil eller mapp | Innehåll |
|---|---|
| `kontrakt.ts` | Typerna mellan sidan, scenerna och webbläsarproven |
| `start.ts`, `startprogram/` | Startprogrammet: databasen, webben, kontot och fördelaren framför dem |
| `provsida.ts`, `sida/` | Servern, listan över scener och koden i webbläsaren |
| `webblasare.ts` | Startar Chrome och samlar felen ur konsolen |
| `startat/` | Prov som behöver en webbläsare eller hela startprogrammet |
| `provdocka/` | Dörren `@scout/prov-klick/provdocka`: en docka av klossar, ett bord och tre rörelser |

**Ett nytt prov** som öppnar en sida eller startar allt läggs i `startat/`. Alla andra prov läggs bredvid koden de prövar.

**En ny scen** är en rad i `sida/lista.ts`, en rad i `sida/start.ts` och en egen fil. Webbläsarproven öppnar varje scen och val i listan. De kräver också att `stang()` lämnar tillbaka allt, så att `minne()` blir noll, och att scenen går att starta igen.

**Senare:** `demo.ts`, som fyller databasen med påhittade bolag, kommer med 5.2.

## Provdockan

Den ersätter den riktiga dealern i prov, eftersom inga dockor får ligga i Git. Måtten är egna och runda.

- Filten är y = 0, +x är dealerns vänstra sida och +z är mot spelarna. Allt är i meter.
- `skelett.ts` har lederna. `spar.ts` räknar varje ruta ur ledvridningar, så spårets punkter är facit för animationen.
- *Vila* och *Ge ett kort* är riktiga rörelser. *Handen för lågt* är fel med flit: fingrarna är över filten i ruta 14 och 15 men under den emellan. Bakningen ska rätta det.
- three.js tar bort punkten i `eye.L` och `eye.R`. Filens namn ligger i `userData.name`.
- Koden är ren: varken three, Node eller webbläsaren utanför provfilen. Spara aldrig en `.glb` i repot.
