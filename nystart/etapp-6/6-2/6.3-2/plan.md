# 6.3-2: radera allt om en person

**Slutsats:** omkring 2 000 rader med prov (skattat; förplanen sade 1 350) i tre delar som byggs samtidigt. Ägaren kan radera en påhittad person på den egna datorn, från knappen till *Raderad*. Ingen databasfil, inget yttre beroende, inget i molnet. `PERSONFILER_OPPNA` rörs inte.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `tjanster/dealerworker/jobb/radera-person.ts` (ny), `jobb/index.ts` | Jobbet, varv för varv | 140 | A |
| `typer.ts`, `forsok.ts`, `program.ts`, `LAS-MIG.md` i samma mapp | Det publika lagret till raderingen, sista framsteget före `vanta`, databasfil 68 krävs | 80 | A |
| `prov/klick/start.ts`, `startprogram/dealerworker.ts` | Dealerworkern läser samma fillager som studion | 20 | A |
| `ytor/studio/personrutter.ts`, `jobbrutter.ts` (ny) | Kontraktet, avsnitt 3. **Skrivs först av allt** | 50 | B |
| `ytor/studio/app/api/personer/[id]/foljd`, `radera`, `jobb/[id]`, `jobb/[id]/avbryt` (`route.ts`, `rutt.ts`) | De fyra rutterna | 170 | B |
| `grund/publicering/lagring/publicera.ts`, `LAS-MIG.md` | En ny dealer gör raderingens paus till bolagets egen | 15 | B |
| `ytor/webb`: `app/spelbolag/bolagsspel.tsx`, `[bolag]/spelen.ts`, `texter/spelbolag/start.ts`, `andra.ts`, `texter/fel/publicering.ts` | *Pausat: dealern är borttagen. Välj en ny dealer.* och *Välj dealer* | 45 | B |
| `ytor/studio/app/(skapa-dealer)/1-input/`: `radera.tsx`, `raderingen.ts` (nya), `personkort.tsx`, `personer.tsx`, `page.tsx` | Knapparna, rutan, förloppet på kortet | 340 | C |
| `ytor/studio/delar/jobbrad.tsx`, `jobblage.ts` (nya), `posta.ts` | Jobbraden, dess rena kod, och `hamta` bredvid `posta` | 160 | C |
| `ytor/studio/texter/personer.ts`, `texter/jobb.ts` (ny), `LAS-MIG.md` i `ytor/studio` och `prov/klick` | Orden och beskrivningarna | 100 | C |
| Prov | Avsnitt 4 | 880 | A, B, C |

**Avgöranden**

1. **Ett varv av jobbet:** `korRadering` i en egen transaktion, sedan bort med de begärda filerna ur sitt lager en timme efter att tillståndet gick ut, gravsten för varje sådant tillstånd utan rad, och `markeraRaderad` först när filen är borta och den publika adressen nekar. Är något kvar: `framsteg` med antalen och `vanta`. Annars `klart`, med `korRadering` en gång till i `las`. Den kastar om något har kommit till. Timmen behövs för att en uppladdning som började i tid kan bli klar efteråt: togs filen direkt låg den kvar för gott. Raderingen kan därför ta drygt en timme efter den senaste uppladdningen.
2. **Jobbet skriver utanför `las` och `spara`,** det enda som gör det. Varje steg går att göra om, och ett avbrott mitt i fortsätter i nästa försök.
3. **Förplanens minut mellan två varv behövs inte.** Det sista varvet pausar spelen och avslutar i samma transaktion, under bolagens lås (läst i `068`).
4. **Framsteget tappas i dag när ett kort varv slutar med `vanta`** (läst i `forsok.ts`). Då hade kortet stått tomt. Det skickas nu före `vanta`.
5. **Med den lokala filklienten mot en databas på nätet hämtas jobbet aldrig,** samma villkor som städningen. Annars hade det sagt att filer är borta som det inte ser.
6. **K09:** `068` nekar redan sena jobb, och `borjaRadera` ber de andra sluta. Slingan ändras inte. Ett prov visar att ett pågående jobb väntas in.
7. **Raderingens paus går inte att häva i dag, inte ens med en ny dealer** (läst i `lage.ts` och `publicera.ts`). Byter publiceringen dealer blir pausen därför den som gällde före raderingen. `068` skriver över den, men journalen har den kvar: hade Scout pausat spelet blir den `scout`, annars `operator`, och då trycker bolaget *Öppna*. Vyn Utvecklare får inte läsa journalen, så publicerar Scout blir pausen alltid `scout`. Samma dealer behåller raderingens paus. Har samma scen fått en ny dealer i en senare version räcker det att spara den. En sparning öppnar aldrig spelet.
8. **Rutan har inga kryssrutor:** alla spel byter namn. Kvittot skickas tillbaka oläst. Har något ändrats svarar rutten `andrad_plan`, och rutan läser om.
9. ***Ta tillbaka samtycket* öppnar samma ruta,** för följden är densamma. Den säger det överst.
10. **Rutten svarar bara med jobbets id.** Journalen får `person.erasure_started` bara när jobbet är nytt. Namnet står i kroppen och i databasen, aldrig i en adress, en logg eller ett fel.
11. **`Jobbrad` vet inget om radering.** Den som använder den skickar med raderna, som ritas när jobbet har ett framsteg. Innan dess säger den själv att det börjar strax, och efter en minut i kön att det väntar på sin tur. *Avbryt* och *Försök igen* skickas också med, om de finns. Raderingen har ingen *Avbryt*. *Försök igen* öppnar rutan, för namnet krävs igen.

**Lämnas**

| Vad | Till |
|---|---|
| Varningen i steg 4 om att namnet syns för spelare. Steg 4 sparar inget och har inget namnfält än | 6.1-1, *Spara scenen*, vid namnfältet |
| Radering hos leverantören. Köpen är avstängda, så antalet är alltid noll | 6.4-5 |
| Molnets fillager och frågan till den publika adressen på nätet. Här finns bara platsen för den | 5.1 F11 och 6.4-F4 |
| Knappen *Välj dealer* för Scouts egna spel | Ledet som äger `app/chef` |

Växer leveransen förbi 2 500 rader går bolagets del (publicering och kort, omkring 180 rader) som en egen PR. Den delar inga filer med resten.

## 2. Det ägaren kan se

`node prov/klick/start.ts --port 4850`, logga in med Scouts konto som skrivs ut, och öppna `http://localhost:4850/studio/1-input`.

1. *Ny person*, ett påhittat namn, *Läs texten*, *Samtycket är lämnat*.
2. *Radera allt om personen*. Rutan säger antal filer, dealrar, spel som pausas och spel som byter namn. Fel namn låser *Radera för gott*.
3. Rätt namn. Kortet visar förloppet och blir *Raderad* inom omkring 15 sekunder, så länge dealerworkern kan vila. En omladdning mitt i visar samma förlopp.

**Går inte att klicka fram än:** en person med filer, dealrar och spel, och bolagets pausade kort. Ingen dealer kan knytas till en person före 6.3-3. Talen i rutan är därför noll. Skärmbilderna av en full ruta och av bolagets kort görs med ett tillfälligt skript mot den egna databasen, och kvittot säger det.

## 3. Dörrar

```ts
// ytor/studio/personrutter.ts (utökas; ren, läses också av webbläsaren)
export type Foljdsvar = { foljd: Raderingsfoljd; spel: Raderingsspel };
export type Raderingsfraga = { namn: string; kvitto: string };
export type Raderingssvar = { jobb: { id: string } };

// ytor/studio/jobbrutter.ts (ny, ren)
export type Jobbsvar = { jobb: {
  id: string; typ: string; lage: Jobblage; framsteg: Framsteg | null; fel: Felkod | null;
  avbryts: boolean; skapad: string; slut: string | null;
} }; // aldrig jobbets mål
export type Avbrottssvar = { utfall: 'begart' | 'redan_klart' | 'gar_inte' };

// ytor/studio/delar/jobbrad.tsx (ny)
export function Jobbrad(val: {
  jobb: Jobbsvar['jobb']; rubrik: string; rader: (framsteg: Framsteg) => readonly string[];
  avbryt?: () => Promise<void>; igen?: () => void; onKlar?: () => void;
}): ReactNode;
// ytor/studio/delar/posta.ts (utökas)
export function hamta<T>(vag: string, las: (data: unknown) => T | null, val: { tid: number; avbrott?: AbortSignal; hamta?: typeof fetch }): Promise<Postsvar<T>>;

// tjanster/dealerworker/typer.ts (ändras, bara för radera-person)
export type Raderingslager = Jobblager & Pick<PrivatLager, 'taBort'> & {
  readonly publikt: Pick<PubliktLager, 'taBort'>;
  /** Sant när den publika adressen inte längre ger filen. Lokalt: när filen är borta ur lagret. */
  adressenNekar(sokvag: string, avbryt?: AbortSignal): Promise<boolean>;
};
```

| Rutt | `skyddad()`: scout, utvecklare och | Gör |
|---|---|---|
| `GET personer/[id]/foljd` (och `HEAD`) | `person.radera` | `raderingsfoljd` och `lasRaderingsspel` i samma läsning |
| `POST personer/[id]/radera` | `person.radera` | `borjaRadera`, `lasOmAktor`, journalen om jobbet är nytt. En transaktion |
| `GET jobb/[id]` (och `HEAD`) | `innehall.lasa` | `lasJobb` |
| `POST jobb/[id]/avbryt` | `innehall.skriva` | `begarAvbrott`. Raderingen svarar `gar_inte` |

`publiceraVersion` behåller sin signatur. Det som ändras är pausen i svaret, avgörande 7. Den läser journalen genom `lasJournal`, en dörr som redan finns.

## 4. Prov

**Ur de gamla repona: 0 fall.** Inget av dem raderar en person. Alla nedan är nya.

| Var | Vad | Fall | Del |
|---|---|---:|---|
| `tjanster/dealerworker/jobb/radera-person.test.ts` (ny, databas) | Privat och publik fil borta och raden `erased` · tillstånd väntas in tills ingen uppladdning kan komma efter, sedan gravsten · pågående jobb och öppen mapp väntas in, med antalen i framsteget (K09) · avbrott mellan filen och raden fortsätter, en radering · adressen som inte nekar håller kvar jobbet · inget namn i loggen | 6 | A |
| `prov/forsok.test.ts`, `program.test.ts` i samma mapp | Framsteget före `vanta` · jobbet hämtas inte mot en databas på nätet · bara raderingen når det publika lagret | 3 | A |
| `prov/klick/startat/sidan/uppladdningen.test.ts` (databas) | Utloggad, bolagskonto och chef får samma nej på de fyra rutterna, vare sig id:t finns eller inte · fel namn och gammalt kvitto ändrar inget · dubbla tryck och omförsök ger ett jobb och en rad i journalen · raderingen går inte att avbryta · inget namn i svar eller journal | 4 | B |
| `ytor/studio/prov/rutter.test.ts` | De nya raderna stämmer med koden, och kropparnas form | 1 | B |
| `grund/publicering/prov/publicera.test.ts` | Ny dealer byter raderingens paus, samma dealer behåller den, en annan paus är orörd · Scouts paus före raderingen gäller igen efter bytet, och bolaget häver den inte · ny version av samma scen byter pausen bara när den visar en annan | 3 | B |
| `bolagsskrivning.test.ts`, `ytor/webb/app/spelbolag/prov/spelen.test.ts` | *Öppna* nekas, ny dealer väljs, *Öppna* går · samma scen i en ny version med en annan dealer går att spara · kortet har *Välj dealer* och ingen *Öppna* | 3 | B |
| `1-input/prov/raderingen.test.ts`, `ytor/studio/delar/prov/jobblage.test.ts` (nya) | Rutans rader, även noll · knappen låst vid fel namn · två tryck en fråga, tappat svar samma fråga · ord för varje läge och för det som väntas in · frågorna slutar när jobbet är slut · *strax* sägs bara den första minuten, aldrig efter ett fel · det senaste framsteget står kvar | 9 | C |
| `prov/klick/startat/sidan/start.test.ts`, stegen i `raderingen.ts` (ny) | Punkt 1–3 i avsnitt 2 med dubbelklick och omladdning. **Körs av CI** | 1 | C |

Klickprovet trycker *Radera för gott* tidigt och prövar rutan på ett annat kort medan det väntar. Dealerworkerns vila kan ändå ta det förbi tio sekunder.

## 5. Beroenden och gränser

- `ytor/studio/package.json`: `@scout/grund-jobb`, repots eget paket. Låsfilen följer med. Webbläsaren når bara `@scout/grund-jobb/typer`.
- `granser.json`: ingen ändring. Studion får redan läsa `grund`.

## 6. Delar

| Del | Skriver i | Väntar på |
|---|---|---|
| **A: jobbet** | `tjanster/dealerworker/`, `prov/klick/start.ts`, `prov/klick/startprogram/` | Inget |
| **B: rutterna och bolaget** | `ytor/studio/personrutter.ts`, `jobbrutter.ts`, `app/api/`, `prov/rutter.test.ts`, `package.json`, låsfilen, `grund/publicering/`, bolagets filer i `ytor/webb`, `uppladdningen.test.ts`, `bolagsskrivning.test.ts` | Inget. Skriver kontraktet först av allt |
| **C: sidan** | `1-input/`, `delar/`, `texter/`, `prov/texter.test.ts` och `LAS-MIG.md` i `ytor/studio`, `raderingen.ts` och `start.test.ts`, `prov/klick/LAS-MIG.md` | Läser B:s kontrakt. Klickar igenom när A och B finns |

## 7. Till ledaren

1. **För att radera en påhittad person i molnet krävs, i ordning:** databasfilerna till och med `068` körda · molnets fillager (5.1 F11) och tjänstens avbild (6.4-F4), för i dag har dealerworkern bara den lokala filklienten och vägrar starta i produktion · en bakgrundstjänst på Render utan öppen adress, med ägarens ja till kostnaden · `DEALERWORKER_DATABAS_URL` med rollen `dealerworker` och fullt prövat certifikat, `DEALERWORKER_MAPP` och `DEALERWORKER_FILMAPP`, och det som F11 lägger till · studion utrullad med rollen `studio`.
2. **Adressen som ska neka** är den publika filens egen (`publikAdress`), hämtad utan inloggning. Personen i provet måste därför ha en dealer med minst en publik fil, och det går först efter 6.3-3. `PERSONFILER_OPPNA` ska vara osatt tills provet är gjort.
3. **`grund/publicering` ändras av den här leveransen,** avgörande 7. Utan det kan bolaget aldrig öppna spelet igen.
4. **Scouts egen paus skrivs över av raderingen** (läst i `068`), men den kommer tillbaka vid dealerbytet, avgörande 7. Sökningen går sida för sida genom bolagets journal, för `lasJournal` kan inte fråga efter ett enda spel. Den stannar vid spelets senaste paus. En dörr i `grund/bolag` som läser ett spels rader hade varit snabbare, och hade låtit Scout ge pausen tillbaka till bolaget.
5. `plan-6-2.md` och `dorrar-6.md` säger fortfarande att spelen kryssas i rutan.
6. `main` har gått vidare sedan grenen skapades. Ta in den före PR:en: `start.test.ts`, `prov/klick/LAS-MIG.md` och låsfilen ändras här.
