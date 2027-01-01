# PR 7-bord: prova ett eget bord i den grå studion

**Slutsats:** två PR:er. Först kontraktet, sedan studions del. Utvecklaren väljer en 3D-fil för bordet på sin dator, ser korten delas på det och får veta om de hamnar rätt. Filen läses bara i fliken. Ingen rutt, ingen databasfil, inga pengar, inget nytt beroende och ingen ändring i `granser.json`. **Egen sko och slask är inte med.**

## 1. Innehåll

Filer utan mapp ligger i `ytor/studio/app/(studion)/4-gra-studio/`.

| Fil | Gör | PR |
|---|---|---|
| `innehall/bord/kontroll.ts` | Sist: `BORDSPUNKTER` och `provaBordsmatt`. Ren regel: höjderna in, bristerna ut | Kontraktet |
| `visning/scen3d/bordsmatning.ts` | Egen dörr. Läser formen ur filen, mäter ytan under varje kort, ring, sko och slask, och svarar var bordet ska stå | Kontraktet |
| `visning/scen3d/eget-bord.ts` | Ställer bordet i scenen där mätningen säger. Hämtas först när den behövs | Kontraktet |
| `visning/scen3d/bord.ts`, `egen-modell.ts` | Delar ut det som det egna bordet har gemensamt med det vanliga bordet och den egna modellen | Kontraktet |
| `visning/scen3d/index.ts`, `typer.ts` | Sist i `Uppspelare`: `egetBord` | Kontraktet |
| `egen-fil.ts`, `filruta.tsx` | Flyttat ur `egen-docka.ts` och `prova-docka.tsx`: storleken, tiden, avbrott, nytt val, ny scen, knapparna och fokus. Dockan gör som förut | Studion |
| `filprovet.ts`, `bordsarbetaren.ts` | Bordets webbarbetare, bredvid dockans. Samma start, tidsgräns och stopp | Studion |
| `eget-bord.ts`, `prova-bord.tsx` | Det som är eget för bordet: hur det ställs, och vad beskedet säger | Studion |
| `gra-studio.tsx`, `valj.tsx`, `ytor/studio/texter/gra-studio.ts` | Rutan står under *Bord*. Orden sist | Studion |

## 2. Avgöranden

1. **Korten ligger aldrig någon annanstans.** Deras platser är `innehall/bord/platser.ts` och `MATT`, och filen ändrar inget av dem. Det är bordet som ställs efter korten: `egetBord` får ett läge och en storlek för bordet och rör inget annat i scenen. Skon, slasken, kameran och dealern står också där de stod.
2. **Utfallet är serverns.** Handen räknas av samma rutt som förut. Rutten får aldrig veta att ett eget bord visas, och inget i filen når den.
3. **Filen prövas och mäts i en webbarbetare, aldrig på sidans tråd.** `provaEgenDocka` säger om den går att öppna: storlek, yttre adresser, trasiga listor, för stora bilder. Det en docka saknar betyder inget för ett bord. Sedan mäter `matBord`. Allt ryms i 20 sekunder, och *Avbryt*, ett nytt val eller en lämnad sida stänger arbetaren mitt i räkningen. Scenen får 15 sekunder till. En fil på 81 MB med 4,5 miljoner trianglar tog 3 till 5 sekunder att mäta på en lastad dator. I webbläsaren stod sidans tråd som längst still i 0,3 sekunder med den filen, och *Avbryt* tog 0,1.
4. **Måttet tas på ytan, inte på namn i filen.** En 3D-fil säger inte var korten ska ligga. Därför mäts höjden där korten, ringarna, skon och slasken faktiskt hamnar. Det fungerar för vilken fil som helst.
5. **Gränserna:** 0,2 mm över täcker ett kort, som är 0,3 mm tjockt. 3 mm under, och bredden 1 till 3 m, är skattade.
6. **Ett bord som inte passar visas ändå, flyttat.** Ett bord med golvet på höjden 0 hade annars stått ovanför kameran och inte synts. Beskedet gäller filen som den är gjord, och säger med mått vad som ska ändras. Ligger kort och annat löst bredvid bordet i filen ställs det efter sin bredaste del.
7. **Färgerna:** har filen materialet `filt` gäller valet av bord och trycket, som för ett sparat bord. Annars behåller filen sina egna färger, och rutan säger det.
8. **Det förra bordet står kvar** tills det nya är framme, också vid ett nej och efter *Avbryt*. *Ta bort bordet* ger tillbaka det vanliga. En ny nivå (*Dator*, *Telefon*, *Enkel*) ställer fram samma bord igen, utan att mäta om det.
9. **Aldrig ett värde i scenen.** Bordet står inte i adressen, i flikens minne eller i en sparad scen. Filnamnet visas bara i rutan, aldrig i ett fel eller i konsolen.

## 3. Det ägaren kan se

```
node prov/klick/start.ts --port 4890 --filer <mapp med bord.glb>
```

Logga in med Scoutkontot, välj *Utvecklare* och öppna steg 4. Under *Bord*: *Prova eget bord*, välj en 3D-fil, läs beskedet och tryck *Spela en hel hand*. *Ta bort bordet* ger tillbaka det vanliga. Utan mappen visas provbordet.

## 4. Prov

| Fil | Prövar |
|---|---|
| `innehall/bord/prov/eget-bord.test.ts` | Varje brist för sig, gränserna, och att punkterna ligger på det uppmätta bordet |
| `visning/scen3d/prov/eget-bord.test.ts` | Mätningen och flytten på provbordet, ändrat i kod. Korten, skon och slasken ligger kvar. Det förra bordet kvar vid fel, avbrott och nyare val. Färgen, trycket och minnet |
| `4-gra-studio/prov/eget-bord.test.ts` | Filer genom den riktiga arbetaren, läget, ny scen, och varje besked ritat |
| `4-gra-studio/prov/egen-docka.test.ts` | Dockans fall är kvar som de var. Bara arbetarna läser kontrollen och mätningen |
| `prov/klick/startat/studion/eget-bord.ts` | Ett eget fall i `klick-studion-4`: fel höjd, ett bord som passar ger samma bild som det vanliga, en trasig fil byter inget, en hel hand delas, och inget laddas upp |
| `egna-filer.test.ts`, `gra-studion.test.ts` i samma mapp | Två gamla fall följer den nya rutan: filmens filväljare pekas ut, och *Prova eget bord* står i Tab-ordningen före *Fler val* |

## 5. Kvar

- Egen sko och slask. Lådorna ritas i kod efter måtten, och en egen fil behöver en regel för var mynningen och fickan är.
- Bordet sparas inte. Det gör 6.1-5, som också behöver jobbet som gör filen lätt.
- Om bordet är för tungt för en telefon syns först då.
