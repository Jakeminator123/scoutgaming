# Bolagets yta: vad den gamla visar och vad som ska med

Läst på commit `09a3002b`. Koden är läst, inte körd, och inga skärmbilder är tagna.

## Slutsats

- **Bygg tre menyval: Spel, Rapport, Team**, plus "Nytt spel". Den gamla menyn har 8 val (mätt).
- **Det viktigaste flödet finns inte i den gamla portalen:** bolaget kan inte lägga ut ett spel. Det kan bara begära ett till via ett e-postutkast. "Nytt spel" måste ritas nytt.
- **Spelkortet är den bästa förlagan:** status, förhandsvisning, få val och en knapp, Publicera.
- **Rapporten och Team bärs nästan rakt över.** Beloppen görs om till hela ören ur `settlements`, och rollerna blir två.
- **Resten är brus:** utseenderedigeraren, dealers, spelare, integration, hjälp, journal, sökpalett och koncernord (paket, tilldelning, materialval, revision).

| Mått | Tal | Typ |
|---|---|---|
| Menyval i dag / förslag | 8 / 3 | mätt / räknat |
| Skärmar och lägen i tabellen nedan | 14 | räknat |
| Behörigheter i dag / roller i målbilden | 14 / 2 | mätt |
| Rader i `components/{partner,portal}` och `lib/partner-*` | 6 434 | mätt (`wc -l`) |

Förkortningar: `C/` = `apps/admin/components/`, `L/` = `apps/admin/lib/`, `V/` = `C/partner/views/`.

## Skärm för skärm

| # | Skärm | Visar | Bolaget kan | Dom | Källa |
|---|---|---|---|---|---|
| 1 | Inloggning | Användarnamn eller e-post, lösenord, länk för plattformens personal | Logga in | **Behövs**, går upp i den gemensamma inloggningen | `C/partner/partner-login.tsx:23-77` |
| 2 | Välj lösenord | Samma formulär som studions, nås via länk i mejl | Aktivera kontot | **Behövs**, gemensam sida | `apps/admin/app/partner/set-password/page.tsx` |
| 3 | Bolagslista | Kort per bolag kontot når, sök | Öppna ett bolag | **Bara vid fler än ett bolag.** Med ett bolag: gå direkt in | `C/partner/partner-workspace.tsx:15-45` |
| 4 | Översikt | Öppna spelbord av totalt; rundor, insatser, netto (7/30 dagar) med förändring; dagdiagram med vald dags topp 5; spelbordstabell; "Väntar"; tilldelat material | Byta period, valuta och dag; öppna ett bord eller lobbyn | **Slås ihop** med Spel och Rapport | `V/overview.jsx:21-144` |
| 5 | Spelbord, lista | Liten bild, namn, nivå, språk, Öppet/Pausat; länk till "Bolagets standard" | Välja bord; begära ett till | **Behövs**, blir startsidan "Spel" | `V/rooms.jsx:285-349` |
| 6 | Spelbordskortet | Förhandsvisning; fälten bakgrund, bord, nivå, språk, dealer (om rätt), panel och marker; "Det här styr ni"; statusrad | **Publicera**, Ångra, Pausa/Öppna, begära dealer | **Behövs**, förlagan för spelsidan | `C/table-card.tsx:147-265`, `L/rooms/table-card.mjs:128-188, 301-313`, `L/partner-table-api.mjs` |
| 7 | Bolagets standard (utseende) | Flikar, scen, lager, panel, marker, utkast, granska, publiceringshistorik | Spara utkast, granska, publicera, kasta, återställa | **Brus.** Eget tema är inte med i första versionen | `C/partner-appearance.tsx` |
| 8 | Dealers | Kort per tilldelad dealer och var den står | Begära annan dealer | **Brus.** Dealern hör till scenen | `V/dealers.jsx:44-85` |
| 9 | Spelare | Bara tomläge | Inget | **Brus** | `V/players.jsx` |
| 10 | Rapporter | Rundor, insatser, utbetalt, netto (andel av insats); dagdiagram; tabell per bord | Byta period (7/30) och valuta | **Behövs** | `V/reports.jsx:11-62`, `V/report-figures.mjs`, `L/partner-game-readout.mjs` |
| 11 | Team | Medlemmar med roll och status, sök, rollförklaringar, journal under | Bjuda in, byta roll, stänga av, återaktivera (med bekräftelse) | **Behövs**, utan rollkort och journal | `V/team.jsx`, `C/partner/partner-team-loader.mjs`, `L/partner-team-api.mjs` |
| 12 | Integration | Startadress, kopiera, maskerade API-nycklar | Öppna lobbyn, kopiera | **Brus**, utom lobbyadressen (en rad på Spel) | `V/integration.jsx:35-59` |
| 13 | Hjälp och kontakt | Begäran (9 slag), menyförklaring, rollens rätter, ordlista | Öppna e-postutkast | **Brus.** En kontaktrad räcker | `V/help.jsx:9-70` |
| 14 | Nekad sida | 403, rollen och behörigheten, tekniska detaljer | Gå till översikten | **Förenklas:** en mening och en knapp, ingen kod | `C/partner/partner-operator-workspace.jsx` (`DeniedView`) |

Skalet runt alla vyer: sidomeny med bolagsnamn, senaste publicering, räkneverk för dealers, bakgrunder och bordsgrafik, bolagsväljare, tema, språk, sökpalett, Byt konto, Logga ut. **Behåll** namn, menyn, bolagsväljaren (bara vid fler än ett) och Logga ut. Källor: `C/partner/partner-operator-workspace.jsx`, `C/portal/`.

## Vad bolaget kan göra: spel, bord, team, rapport

| Område | I dag | Nytt (målbilden avsnitt 5) | Skillnad |
|---|---|---|---|
| Spel: skapa | Går inte, plattformen skapar | Välj tilldelad scen, namn, språk, gräns, publicera | **Nytt flöde** |
| Spel: ändra | Bakgrund, bord, nivå, språk, ibland dealer, panel, marker | Scen, namn, språk, gräns; ny version vid publicering | 7 val blir 4 (räknat) |
| Bord: öppna/pausa | Ja, om rätten finns | `admin` pausar och öppnar, men häver aldrig chefens paus | Visa "Pausat av oss" utan knapp |
| Bord: flera per spel | Spel och bord är samma rad | Spelet är det bolaget lägger ut, borden under det sköter servern | Ordet "spelbord" utgår ur ytan |
| Team | Tre roller: administratör, redaktör, läsare | Två: `admin` gör allt, `member` läser | Rollvalet blir ett val av två |
| Rapport | Per spelbord, kronor med decimaler, ur revisionsloggen | Per spel, hela ören ur `settlements`, per valuta | Ny datakälla, samma vy |

## Förslag till ny yta

Alla val nedan är mina. Skälet står efter varje.

| Sida | Innehåll | Primär knapp | Skäl |
|---|---|---|---|
| **Spel** (start) | Rad per spel: stillbild, namn, Öppet/Pausat, rundor 7 dagar. Överst lobbyadressen med Kopiera | Nytt spel | Översikten upprepar listan och rapporten |
| **Nytt spel / Ändra spel** | 1. Scen (bilder). 2. Namn. 3. Språk. 4. Gräns. Förhandsvisning bredvid. Förval ifyllda | Publicera | En sida, ingen guide: 4 val |
| **Rapport** | Fyra tal, dagdiagram, tabell per spel, 7/30 dagar, valutaväljare bara vid flera | ingen | Bevisad vy |
| **Team** | Medlem, roll, status; bjud in med e-post och roll | Bjud in | Bevisad vy |

Förval: språk = bolagets senaste val, gräns = den mittersta nivån, namn = scenens namn, scen = den enda om bara en finns.

## Beteenden som ska bäras över

| Beteende | Källa |
|---|---|
| En valuta i taget, aldrig summerade; störst insats är förval | `V/report-figures.mjs`, `V/overview.jsx:16-19` |
| Inga påhittade tal: tomläge när siffror saknas, förändring bara när perioden före finns | `V/report-figures.mjs` (`reportChange`) |
| Varning när perioden inte kunde läsas helt | `V/report-figures.mjs` (`reportsTruncatedNotice`) |
| "Publicera, så syns det för spelarna efter pågående runda" | `V/rooms.jsx:331` |
| Fråga innan osparade val lämnas | `C/partner/partner-navigation-guard.mjs`, `V/rooms.jsx:297-300` |
| Servern avgör behörighet; nekad vy läser aldrig datan | `L/partner-data.mjs` (`partnerWorkspaceData`) |
| Ett val bolaget inte styr visas som värde med en kort orsak | `C/table-card.tsx` (`tcard-fixed`) |
| Ett sparat val som inte längre erbjuds sägs rent ut | `C/table-card.tsx` (`Lost`) |
| Sista administratören kan inte stängas av; varje åtgärd bekräftas med följden | `V/team.jsx` |
| E-postadresser visas inte i listan | `V/team.jsx`, listans kolumner |

## Tekniskt brus att ta bort

| Brus | Exempel | I stället |
|---|---|---|
| Interna ord | Paket, publiceringsnummer, tilldelning, materialval, insatsprofil, bordsgrafik, lager | Spel, scen, språk, gräns |
| Konto-id och behörighetskoder | Verktygstips med konto-id, `tables.read` på 403-kortet | Inget |
| Rå adress | `/game?operator=...` i kodruta | Hel lobbyadress med Kopiera |
| Tre publiceringssätt | Utkast–granska–publicera, "Spara och publicera", "Publicera" | Ett: **Publicera** |
| Två vyer av samma tal | Översikt och Rapporter | Rapport |
| Plattformens genvägar | Länkar till Admin och spelarlobby, "intern administratör" i kundens yta | Bara i chefens yta |
| Två språk och temaval i portalen | sv/en i varje vy (`C/partner/partner-copy.mjs`) | Svenska texter samlade på ett ställe, temat följer enheten. Spelets språk väljs per spel |

Sista raden är ett val jag gör för "få val". Ett bolag som inte läser svenska kräver att engelskan kommer tillbaka; samlade texter gör det billigt.

## Fel och luckor att inte kopiera

| Fynd | Följd | Gör så här | Källa |
|---|---|---|---|
| Översikten skriver "Publicerad av Scoutgaming" för varje publicering | Fel när bolaget själv publicerat | Visa bara datum | `V/overview.jsx:59` |
| Hjälpens e-postutkast saknar mottagare | Bolaget måste själv hitta adressen | Fast kontaktadress ur inställning | `V/help.jsx` (`materialRequestMailto`) |
| 30-dagars förändring kräver 60 dagar, men fönstret är 30 | Visas aldrig för 30 dagar | Läs dubbla perioden | `V/report-figures.mjs`, `L/partner-game-readout.mjs` (`REPORT_WINDOW_DAYS`) |
| Inbjudan: noten lovar aktiveringsmejl till ny adress, felsvaret 422 säger att kontot inte finns | Oklart vad som gäller | Prova i etapp 4:s teamprov; ett besked i ytan | `C/partner/partner-team-loader.mjs:58, 112` |
| Vyn anropar pausen direkt från knappen | Risk för paus av misstag (ej provat) | Bekräfta och säg följden | `C/table-card.tsx:232` |

## Öppet för förplanen

| Fråga | Mitt val | Skäl |
|---|---|---|
| Vad heter "gräns" för bolaget? | Nivånamn med belopp under, som nivåvalet i dag | Inga tekniska ord, och beloppet syns (`L/rooms/table-card.mjs:134`) |
| Kan bolaget ta bort ett spel? | Nej, bara pausa | U6 och U7 lägger borttagning hos chefen |
| Ser `member` rapporten? | Ja | `member` läser |
| Aktiva spelare i bolagets rapport? | Nej i första versionen | Målbilden ger det talet till chefen |
| Krävs mejlutskick? | Ja, för inbjudan och lösenord | Utan det går Team inte att prova; kontrollera att utskicket finns i etapp 4 |
