# Bolagen

Bolagen, deras medlemmar och journalen. Här prövas om en aktör får göra något med ett bolag.

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-bolag` | Bolagslåset, bolag, team, valet av lösenord med länk, journalen, `kravBehorighet`, `bolagBakom` och `provaSpelartilltrade` | Publiceringen, spelservern och ytornas server |
| `@scout/grund-bolag/slug` | Adressens form, `UPPTAGNA` och valet av bolag ur adressen. Ren kod | Alla, också webbläsaren |
| `@scout/grund-bolag/behorighet` | Bolagsrollernas rätter, `VYNS_RATT` och vem som får ändra vem. Ren kod | Alla, också webbläsaren |
| `@scout/grund-bolag/borttagning` | `taBortBolag` och listan över det som alltid behålls | Bara `grund/publicering` |

Namnen i dörrarna låses av `prov/dorr.test.ts`.

## Behörigheten

- **`provaBolag` i `krav.ts` är den enda prövningen.** `kravBehorighet`, `bolagBakom`, teamet och `lasJournal` går genom den. Den läser om aktören, medlemskapet och bolagets läge vid varje anrop.
- **Läsbeviset gäller ett bolag, en rätt och en transaktion.** Omfånget alla bolag ges bara åt Scout.
- **En bolagsaktör får aldrig veta att ett annat bolag finns.** Okänt, avstängt och borttaget bolag, och ett bolag där personen inte är aktiv medlem, ger samma `saknas`. En aktiv medlem utan rätten får `nekad`.
- **Scout är en egen klass,** aldrig en låtsad medlem. I ett avstängt bolag får Scout läsa, och bara `bolag.andra`, `bolag.lage`, `bolag.tabort` och `spel.tabort` därutöver.
- **En roll har aldrig en rätt som den inte kan använda.** Bolagets administratör bjuder in, stänger av och släpper in läsare. Bara Scout byter roll, utser administratörer och tar bort spel.
- Ingen ändrar sig själv.

## Bolagen och teamet

- **Skrivningen går alltid så här:** lås, läs om aktören, pröva rätten, jämför revision, skriv, journal.
- Samma läge eller samma namn en gång till ändrar inget i bolaget och ger ingen journalrad.
- **Den sista aktiva administratören** går inte att sänka eller stänga av. De aktiva räknas i `andraMedlem`, under bolagets ensamma lås.
- **Scouts eget bolag** stängs aldrig av och tas aldrig bort, men får ha medlemmar.
- Ett borttaget bolag öppnas aldrig igen, och dess adress förblir upptagen.
- Ett bolag tas bort genom `taBortBolagMedSpel` i publiceringen, aldrig ensamt. Annars står spelen kvar som öppna.
- `bjudIn` ger `null` när kontot redan är klart, annars ett `Brev`. Ytan svarar likadant för båda och skickar brevet efter commit. Annars syns det om adressen redan har ett konto.
- **`bjudIn` nekar den sjätte inbjudan i timmen,** räknat i journalen per person och bolag. En rutt med `bjudIn` har ändå `tak: 'inbjudan'`, som räknar personen över alla bolag.
- **`lasTeam` ger medlemmens maskerade adress, `epost`, och dagen hon kom till, `tillagd`,** men bara åt den som får läsa journalen. En läsare får `null`. Adressen läses ur bolagets egna rader om inbjudningar, hur gamla de än är, och aldrig ur ett annat bolags. Två medlemmar kan ha samma mask.
- `valjLosenord` är den enda vägen att välja lösenord med länk, för alla konton. Lösenordet, medlemskapen och journalen sparas i samma transaktion.
- **En inbjudan gäller i 72 timmar, räknat för varje bolag.** Kontot har en enda länk, och den kan komma från ett annat bolag. `aktiveraMedlemskap` hoppar därför över en rad vars egen inbjudan har gått ut. Bjuder bolaget in igen blir personen medlem direkt. En öppen inbjudan dras tillbaka med `sattMedlemslage`.
- En ny sida med ett eget första led i adressen får en rad i `UPPTAGNA`. Se först att inget bolag har adressen. Annars går bolagets lobby inte att nå, och bolaget försvinner ur den publika listan.

## Journalen

- `skrivJournal` är den enda som skriver i journalen från koden, i samma transaktion som ändringen. En ny handling skrivs i `Handling` i `typer.ts` och i listan i `journal.ts`.
- **Orden från etapp 6 bär aldrig text,** för journalen går inte att rensa: ett namn där hade överlevt personens radering. Varje ord har ett krav i listan, och en rad som bryter mot det kastar `lagring`. Radens `slag` är ordets första led (`dealer` för `dealer.received`). Radens `id` är ett uuid eller ett avtryck (64 hexadecimala tecken), aldrig en `slug`: den kan vara ett namn.
- **Detaljerna till de orden har bara fält som ordet räknar upp.** Fälten står i `FALT`: ett id eller ett avtryck, ett tal eller en kod ur en fast lista. `null` och en lista av samma slag går också. Ett nytt fält eller en ny kod skrivs där och läggs på ordet. Lägg aldrig till ett fält för fri text eller för en `slug`.
- **En rad med ett bolags id syns för det bolagets administratör, med detaljerna.** Av orden från etapp 6 bär bara `game.followed` ett bolag, spelets, och det måste finnas. Alla andra, också `scene.released`, skrivs med `operatorId: null`, annars kastar de. Bolagets egen rad om en scen är `scene.assigned`.
- **`purchase.resolution_started` skrivs när någon trycker på *Red ut*,** i samma transaktion som `redUt` i [kön](../jobb/LAS-MIG.md) och bara när jobbet är nytt. Radens `id` är köpets. Den säger inte hur det gick: det avgör jobbet senare, och det skriver aldrig i journalen. Vilket val det var står i jobbet som `jobbId` pekar på.
- `av` i detaljerna säger vem som handlade. Den läggs dit av `skrivJournal`, och anroparen kan inte skriva över den.
- Läsaren ser bara publiceringar, utan detaljer och utan vem som publicerade: `aktorId` är `null` i det urvalet, för alla. Ett sidmärke från ett annat bolag visar aldrig dess rader.
- Rollen `studio` får skriva rader men inte läsa dem. Därför används inte `RETURNING`.

## Låsordningen

**Bolagets lås tas först,** före kontots och sessionens: `pg_advisory_xact_lock(1, hashtext(id))`, med id:t i gemener. Raden läses i en egen fråga efter låset.

| Transaktion | Först | Eget konto | Egen session | Sedan |
|---|---|---|---|---|
| Skapa bolag | – | Delat | Delat | Ny rad |
| Ändra, stänga eller ta bort bolag | Bolaget ensamt | Delat | Delat | Bolagets rad |
| Byt roll, stäng av, släpp in | Bolaget ensamt | Delat | Delat | Medlemsraden |
| Bjud in | Bolaget ensamt | Delat | Delat | Målkontot ensamt om det saknar lösenord, sedan medlemsraden |
| Välj lösenord med länk | – | Kontot ensamt | – | Medlemsraderna |

- Flera bolag låses i id-ordning. `lasBolagDelat` sorterar själv.
- Samma bolag tas aldrig ensamt efter delat i samma transaktion: två som gör det samtidigt låser fast varandra. Det kastar `lagring`.
- En skrivning utan bolagets lås kastar `lagring`. `bolagBakom` tar det själv, ensamt, i en skrivande transaktion.
- Inget lås tas efter en sparpunkt som kan rullas tillbaka. Låset släpps då, men märket finns kvar.

## Importerna

De går bara nedåt, så att `import/no-cycle` är grön:

1. `typer`, `fel`
2. `slug`, `behorighet`, `spelartilltrade`
3. `journal`
4. `bolag`
5. `medlemmar`, `borttagning`
6. `krav`
7. `journallasning`, `team`, `aktivering`

`typer.ts` hämtar bara typer ur `behorighet.ts`. De inre funktionerna står längst ner i `bolag.ts`, `medlemmar.ts` och `krav.ts` och går aldrig ut genom en dörr.

Tabellerna är `identity.operators`, `operator_memberships` och `journal`. SQL räknar upp kolumnerna.

## Det mappen aldrig gör

- Den läser eller skriver aldrig kontots tabeller. Konton når den genom `@scout/grund-konton`.
- Den läser aldrig publiceringen eller plånboken.
- Den skriver aldrig en hel e-postadress i journalen.
- Den skickar aldrig ett mejl. Den lämnar brevet till ytan.
