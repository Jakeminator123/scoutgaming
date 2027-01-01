# 6.1-F6: raderingen och utkastet

**Slutsats:** en databasfil, `071`, som byter funktionen `studio.erase_person` och vyn `studio.person_games`. En utlagd scen vars låsta version visar någon annan ligger kvar när en person raderas, också när utkastet nämner personen, och bolagens spel på den behåller namn och adress. Två delar, omkring 530 rader med prov (skattat), varav 165 är avskrivna ur `068`. Vyn och sökningen efter namn kom till efter granskningen, se avgörande 2, 6 och 7. Inget nytt beroende, ingen ny rättighet, ingen ändrad dörr.

**Felet i dag:** `068` tömmer varje scen vars utkast nämner personens dealer, för gott. Bolagen tappar då en utlagd scen som aldrig har visat personen.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `grund/databas/schema/071-raderingens-utkast.sql` (ny) | `CREATE OR REPLACE` av funktionen `studio.erase_person` och vyn `studio.person_games`, ordagrant ur `068` utom satserna nedan | 220 | databasfilen |
| `grund/databas/schemakrav.ts` | Summan för `071`, sist | 3 | databasfilen |
| `grund/databas/LAS-MIG.md` | Nummerraden sist, och punkten *Raderna ligger kvar efter en radering* | 6 | databasfilen |
| `grund/databas/prov/radera-person.test.ts`, `raderingens-spel.test.ts` | Två prov följer den nya regeln, avsnitt 4 | 25 | databasfilen |
| `grund/databas/prov/raderingens-utkast.test.ts` (ny) | Regeln, och filen i en databas med rader | 170 | proven |
| `grund/databas/prov/raderingslista.test.ts` | Sökningen efter namnet får de nya scenerna, och söker också efter id:n | 30 | proven |
| `innehall/scener/prov/raderingen.test.ts` (ny) | Bolaget kan fortfarande välja scenen | 70 | proven |

**Regeln.** Den senaste låsta versionen avgör först, sedan utkastet:

| Scenen | Label | Utkast | Läge | Mot `068` |
|---|---|---|---|---|
| Senaste låsta versionen visar personen | *Raderad scen* | Tomt | Undanlagd och fast | Som i dag |
| Ingen låst version, utkastet nämner dealern | *Raderad scen* | Tomt | Undanlagd och fast | Som i dag |
| Låst version med någon annan, bara utkastet nämner dealern | **Kvar**, utom när ett ord ur namnet står där | **Tomt** | **Kvar** | Tömdes helt |
| En äldre version visade personen, den senaste någon annan | *Raderad scen* | Kvar utan `namn`. **Tomt om det nämner dealern** | Kvar | `namn` låg kvar. Nämnde utkastet dealern tömdes hela scenen |
| Ingen koppling kvar, men hela namnet står i label eller i `namn` | *Raderad scen* om ett ord ur namnet står där | Kvar utan `namn`, om ett ord ur namnet står där | Kvar | Namnet låg kvar |

Scenens versioner och tilldelningar rörs aldrig. Satserna som byts i funktionen, med tre nya variabler:

```sql
  person_labels := ARRAY(
    SELECT lower(p.label) FROM studio.persons p WHERE p.id = target_person
    UNION SELECT lower(d.label) FROM studio.dealers d WHERE d.id = ANY (person_dealers));
  person_names := ARRAY(
    SELECT '\m' || string_agg(w.word, '\W+' ORDER BY w.place) || 's?\M'
    FROM unnest(person_labels) AS l(label), regexp_split_to_table(l.label, '\W+') WITH ORDINALITY AS w(word, place)
    WHERE w.word <> '' GROUP BY l.label HAVING length(string_agg(w.word, '')) > 1);
  person_words := person_names || ARRAY(
    SELECT DISTINCT '\m' || w.word || CASE WHEN length(w.word) = 2 THEN 's?\M' ELSE '' END
    FROM unnest(person_labels) AS l(label), regexp_split_to_table(l.label, '\W+') AS w(word) WHERE length(w.word) > 1);
  UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now(), revision = revision + 1
    WHERE erased_at IS NULL AND (
      id::text || ':' || (SELECT max(v.version) FROM studio.scene_versions v WHERE v.scene_id = scenes.id)::text = ANY (shown_versions)
      OR NOT EXISTS (SELECT FROM studio.scene_versions v WHERE v.scene_id = scenes.id)
        AND EXISTS (SELECT FROM unnest(person_dealers) AS i WHERE strpos(lower(draft::text), i::text) > 0));
  UPDATE studio.scenes SET revision = revision + 1,
      label = CASE WHEN id IN (SELECT s.scene_id FROM studio.person_scenes s WHERE s.person_id = target_person)
        OR lower(label) ~ ANY (person_words) THEN 'Raderad scen' ELSE label END,
      draft = CASE WHEN EXISTS (SELECT FROM unnest(person_dealers) AS i WHERE strpos(lower(draft::text), i::text) > 0) THEN '{}'
        WHEN id = ANY (named_scenes) OR lower(draft ->> 'namn') ~ ANY (person_words) THEN draft - 'namn' ELSE draft END
    WHERE erased_at IS NULL
      AND (id = ANY (named_scenes) OR lower(label) ~ ANY (person_names) OR lower(draft ->> 'namn') ~ ANY (person_names));
```

**Avgöranden**

1. **Hela utkastet töms,** inte bara dealern. Det är enklast och lämnar inget kvar: varken id, `namn` eller `utlagt`. Ett tomt utkast betyder redan *som den låsta versionen*, så studion visar den. Priset är att andra osparade val i samma utkast också går bort.
2. **Label ligger kvar, utom när ett ord ur personens eller en av dealrarnas namn står i den.** Uppdraget säger både att label är kvar och att namnet aldrig får vara det. Då blir den *Raderad scen*, men scenen är fortfarande aktiv och går att välja. Ett ord på minst tre tecken får inleda ett annat, så förnamnet hittas också. Ett vanligt ord i en dealers namn kan träffa fel. Det kostar bara en label, som går att skriva om.
3. **Revisionen höjs,** så att en öppen flik får krocken i stället för att skriva tillbaka utkastet.
4. **Samtidighet:** låsen är desamma. Den som sparar eller lägger ut personens dealer väntar på personens lås. Byter någon utkastet till en annan dealer just då väntar satsen på raden och prövar den igen.
5. **Körningen:** filen byter en funktion och en vy. Den tar inte bort data, ändrar ingen rad och går att köra mitt i en radering. Ägare och rättigheter följer med, så `03-rattigheter.sql` och `matris.ts` är orörda.
6. **En scen som har bytt dealer före raderingen söks genom hela namnet,** i label och i `namn`. Ett ord räcker inte där: då hade en annan persons scen med samma förnamn bytts.
7. **Bolagens spel på en scen där bara utkastet nämner dealern är orörda.** Avgörande 6 i `dorrar-6.md` säger *visar eller har visat*. Undantaget är ett spel som bär ett ord ur namnet i sitt namn, en adress eller journalen: det byts som förut. Prövningen står i vyn, så rutan och raderingen säger samma sak.

**Lämnas:** vyerna `dealer_files` och `person_scenes` är orörda, och likaså `innehall/scener/lagring.ts`.

## 2. Det ägaren ser

Inget nytt att öppna. På den egna datorn: `node --test grund/databas/prov/raderingens-utkast.test.ts` och `node --test innehall/scener/prov/raderingen.test.ts`.

## 3. Dörrar

Ingen dörr ändras. `SUMMOR` får nyckeln `71`. Funktionen har samma argument, svar och roll:

```sql
studio.erase_person(target_person uuid, erasure_job uuid) RETURNS TABLE (
  done boolean, files_left integer, permits_left integer, purchases_left integer, jobs_left integer, workdirs_left integer)
```

## 4. Prov

Inget flyttas ur de gamla repona: där finns ingen sådan radering. Raderingen körs som rollen `dealerworker`. **S** = ska ses falla mot `068`.

| Fil | Vad | Fall |
|---|---|---:|
| `raderingens-utkast.test.ts`, riktig PostgreSQL | **S** (a, d, f) Låst version med grannen, personens dealer i utkastet och ett `namn` som väntar. En jämförelse av hela databasen visar att bara `draft` och `revision` har ändrats i scenen. Versionen och två bolags tilldelningar är lika. Samma sak för en undanlagd scen och för ett id i versaler. Grannens egna scener är orörda. (e) Ett andra anrop ändrar inget | 1 |
| Samma fil | Nämner utkastet dealern räcker ett ord ur namnet för att label ska bytas, också bara förnamnet. Utan koppling krävs hela namnet, och en scen med samma förnamn är orörd. Scenen är kvar och aktiv | 1 |
| Samma fil, PGlite | Filerna till och med `070`, rader och en påbörjad radering. Sedan `071`: den enda skillnaden är raden i `ops.schema_migrations`, och ägare och rättigheter är lika för funktionen och vyn. Raderingen går klart med den nya regeln | 1 |
| `raderingslista.test.ts` | **S** Scenerna ur tabellen i avsnitt 1 läggs in före raderingen. Efteråt finns namnet inte i någon kolumn, och inget id för personen, dealrarna eller filerna i någon scens `label` eller `draft` | 0 nya |
| `radera-person.test.ts` | **S** *En scen som har bytt till grannens dealer*: `paVag` är kvar och aktiv med tomt utkast, `namn` försvinner ur `bytt` och resten av utkastet är kvar. När grannen sedan raderas töms båda. **S** Ett spel utan namnet på en scen där bara utkastet nämner dealern är helt lika efteråt | 0 nya |
| `raderingens-spel.test.ts` | Första körningen hoppar över både `068` och `071`. Annars körs `068` sist och provet prövar den gamla funktionen. **S** Vyn nämner ett spel på en sådan scen bara när namnet, en adress eller journalen bär ett ord ur namnet | 0 nya |
| `innehall/scener/prov/raderingen.test.ts`, riktig PostgreSQL | **S** Fixturens utlagda scen får en *Provperson A*:s filmdealer i utkastet. `borjaRadera` och `korRadering` körs. `lasBolagsval`, `lasScenval` och `lasPublikScen` som `webb` svarar lika före och efter, för båda bolagen, och deras spel på scenen har samma namn och adresser | 1 |

Fall (b) och (c) provas redan i `radera-person.test.ts` (`tillbaka`, `tomt`) och ska vara gröna utan ändring.

**Så ses de falla:** provet kör tillfälligt satsen ur `068` som superanvändaren efter installationen. Raden tas bort igen, och utfallet skrivs i kvittot.

**Körs, en fil i taget:** de sex filerna ovan, `radera-person-samtidigt`, `filslag`, `schemakrav`, `schema-person`, `schema-klippval`, `roller-person` och `roller-matris` i `grund/databas/prov`, `radering` och `spel` i `innehall/personer/prov`, och `tjanster/dealerworker/jobb/radera-person.test.ts`. Dessutom typer, lint, gränser, form och `node verktyg/repo.ts`.

## 5. Beroenden och gränser

Inga. `innehall/scener` läser redan `innehall/personer`, och provet startar jobbet med SQL i stället för att läsa `grund/jobb`. `granser.json`, `package.json` och låsfilen är orörda.

## 6. Delar

| Del | Skriver | Läser |
|---|---|---|
| **databasfilen** | `071`, `schemakrav.ts`, `LAS-MIG.md`, `radera-person.test.ts`, `raderingens-spel.test.ts` | Inget. Skriver SQL-filen och summan först av allt |
| **proven** | `raderingens-utkast.test.ts`, `raderingslista.test.ts`, `innehall/scener/prov/raderingen.test.ts` | Regeln i avsnitt 1, och `071` när den finns. Ser först proven falla mot `068` |

## 7. Till ledaren

1. **`071` byter också vyn `studio.person_games`,** efter granskningen. Uppdraget nämnde bara funktionen, men avgörande 6 i `dorrar-6.md` gäller spel som visar eller har visat personen, och efter körningen i molnet hade det krävt en ny fil. Ska `068` gälla för spelen stryks vyn ur `071`, och tre prov följer med.
2. **`innehall/scener/LAS-MIG.md` i 6.1-1** säger att en utlagd scen töms. Byt punkten *Raderas en person töms varje scen …* mot: *Raderas en person töms scenen när den senaste låsta versionen visar personen, eller när den saknar låst version och utkastet nämner dealern. Visar den låsta versionen någon annan töms bara utkastet, och bolagen kan fortfarande välja scenen. Ett `namn` som väntar tas bort (`071`).*
3. **`tjanster/dealerworker/program.ts`** bör få `71` i `SCHEMA` när filen är körd i molnet. Annars kan arbetaren radera med den gamla regeln. Mappen är ett annat leds.
4. **Kvar som i dag:** är den senaste versionen spärrad ser bolagen en äldre. Visar den spärrade personen töms scenen ändå, fast den äldre visar någon annan.
5. **Kvar, och går inte att avgöra i databasen:** står bara förnamnet i en scen som inte längre nämner personen ligger det kvar. Ett bolags spel som har tagit sitt namn ur en sådan scen söks inte alls, också när hela namnet står där: ett byte hade brutit länken för ett spel som aldrig har visat personen. Spärren *personens_namn* i 6.1-1 jämför bara hela namnet. Jämför den ord för ord stoppas de flesta sådana namn när de skrivs.
6. **Delade filer:** en rad sist i `SUMMOR` och en sist i nummertabellen. Raden för `071` i `dorrar-6.md` är ledarens.
