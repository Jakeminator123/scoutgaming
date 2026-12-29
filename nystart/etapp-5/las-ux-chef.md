# Chefens yta: vad Scout ser i den gamla koden

**Slutsats.** Scout har ingen ekonomiskärm i dag. Pengar per spel syns bara i Partnerportalen, ett bolag i taget. Chefens översikt byggs därför ny. Flödena för bolag och konton kan tas över.

Läst på commit `09a3002b`. Inget är kört. Sökvägar är relativa till den commiten; `A/` = `apps/admin/`, `K/` = `A/components/admin/`. Tal märkta **läst** står i koden; **räknat** och **skattat** är märkta så. **Bedömning** är mina val.

## 1. Ekonomin i dag

| Fynd | Källa |
|---|---|
| `economy-journal.mjs` har läsning och summering (7/30 dagar, in, ut, netto per valuta), men bara dess prov anropar dem. Skärmarna använder bara beloppsformatet och händelsenamnen. | `K/lib/economy-journal.mjs:22-61`, `K/admin-accounts.mjs:1`, `K/admin-system.mjs:1` |
| `GET transactions` ger de 100 senaste pengaraderna. Ingen skärm läser den. | `A/lib/studio-admin-data.mjs:122-131` |
| Den gamla adressen `/admin/ekonomi` leder till spelarlistan. | `packages/navigation/admin-workspace-routes.mjs:50` |
| Scouts personal kan öppna varje bolags portal och läsa rapporten där. Spelbordets kort länkar dit. | `A/lib/partner-data.mjs:121-125`, `K/table-card-controls.tsx:55` |
| Ingen summa över bolag, inga aktiva spelare och ingen andel Scout-spelare finns någonstans. | hela listan i avsnitt 2 |

## 2. Skärmarna

Admin har 23 sidfiler (räknat). Dealers, Scener och Material (9 st) hör till utvecklaren och tas inte upp. Inloggning och lösenordsbyte (2 st) visar inga tal.

### 2.1 Översikt och pengar

| Skärm | Visar | Beslut den stöder | Till nya chefen | Källa |
|---|---|---|---|---|
| Översikt `/admin` | Tre genvägar; antal bolag, spelbord (öppna), dealers och spelare; listan Väntar; alla spelbord per bolag med bild och Spela | Vad måste rättas nu: saknar spelinställningar, fel material, inte publicerat, klipp saknas, pausat, bolag utan urval | Behåll: Väntar, spelen per bolag och att varje källa läses för sig. Stryk dealers, klipp, material och genvägarna. | `A/app/admin/page.tsx`, `K/admin-overview.mjs:36-60` |
| Portalens Översikt | Öppna spelbord; rundor, insatser och netto för 7 eller 30 dagar; förändring mot perioden före; diagram per dag; dagens fem mest spelade bord; Väntar | Går det upp eller ner, och vilket bord bär det | **Förlaga för chefens startsida** | `A/components/partner/views/overview.jsx` |
| Portalens Rapporter | Rundor, insatser, utbetalt, netto och nettots andel; tabell per spelbord; valutaväxel | Vilket spel ska behållas eller pausas | Förlaga för bolagets sida hos chefen | `A/components/partner/views/reports.jsx`, `report-figures.mjs` |

### 2.2 Bolag

| Skärm | Visar | Beslut den stöder | Till nya chefen | Källa |
|---|---|---|---|---|
| Bolag | Kort med namn, status och antal spelbord; arkiverade för sig | Vilket bolag öppnar jag | Behåll. Lägg resultat för perioden på kortet (Bedömning). Status är alltid "Aktivt" och säger inget. | `A/app/admin/companies/page.tsx`, `K/admin-companies.mjs:31-35` |
| Nytt bolag | Bolagsnamn och adressnamn (förifyllt) | Ta in en kund | Behåll, ett fält och ett förval | `K/company-new-form.tsx` |
| Bolaget | Spelbordskort: dealer, spel, öppet eller pausat, varningar, ändra, publicera, pausa, ta bort; Demolänk; Nytt spelbord | Ska spelet vara öppet | Bara öppna, pausa och ta bort. Chefen ändrar inte bolagets val. | `A/app/admin/companies/[id]/page.tsx` |
| Får använda | Bockar för dealers, bakgrunder, bord, nivåer, språk | Vad får bolaget | Sidan stryks. Scout tilldelar en scen i stället. | `K/company-allowed-form.tsx` |
| Team | Medlem, roll, status; bjud in; rollbyte och avstängning | Vem får publicera för bolaget | Behåll, två roller | `K/company-team-panel.tsx` |
| Inställningar | Standard för nya spel; journal (tid, vem, ändring; 25 åt gången); Ta bort bolaget med förkontroll | Vem ändrade vad; avsluta en kund | Journal och Ta bort behålls, Standard stryks | `K/company-settings-cards.tsx`, `company-settings-flow.mjs:143-170` |

### 2.3 Konton

| Skärm | Visar | Beslut den stöder | Till nya chefen | Källa |
|---|---|---|---|---|
| Spelare | Namn, saldo, status, skapad; sök; Ny spelare, spärra, öppna, byt lösenord, stäng för gott | Ska en spelare stoppas | Behåll och **visa bolaget**: servern skickar det, listan slänger det. Listan och sökningen når bara de 500 senaste. | `K/admin-accounts.mjs:45-55`, `A/lib/studio-admin-data.mjs:112-120` |
| Personal | E-post, aktiverat eller väntar; bjud in, nytt mejl, ta bort | Vem hos Scout kommer in | Behåll. Sista administratören kan inte tas bort. | `A/app/admin/accounts/personal/page.tsx`, `K/account-actions.mjs:283-294` |

### 2.4 Drift

| Skärm | Visar | Beslut den stöder | Till nya chefen | Källa |
|---|---|---|---|---|
| Spelstatus | Spelare, spelbord, dagens sex vanligaste händelser | Inget tydligt | Stryk | `K/admin-system.mjs:43-49` |
| Kortlekar | Bord, skor, pågående rundor, cut card | Inget. Läser solobordets tabell, som raderas. | Stryk | `A/lib/studio-admin-readouts.mjs:20-57` |
| Spelintegritet | Kedjan verifierad eller ej, skor, bevis att hämta | Svara en kund som ifrågasätter en runda | Behåll, nådd från bolagets spel, utan egen meny | `A/app/admin/system/page.tsx:53-69` |
| Integration | Bolagens API-nycklar | Ge eller dra in åtkomst | Stryk (nycklarna utgår) | `A/app/admin/system/integration/page.tsx` |
| AI-agenter | Roller och modeller | Hör till tal och AI-dealer | Stryk | `K/system-agents-tool.tsx` |

Demolänken startar via bolagets API-nycklar och finns inte i flyttlistan. Vill chefen visa en kund ett spel behövs en ny väg; bolagets lobbyadress räcker till dess (Bedömning).

## 3. Talen chefen behöver

Förval (Bedömning): senaste 7 dagarna, den valuta som har flest rundor, alla bolag. Andra val: 30 dagar och valuta. Växeln visas bara när det finns mer än en valuta.

| Tal | Räknas så (ur `settlements`) | Beslut | Finns i dag |
|---|---|---|---|
| Insats | summa `staked_minor` per valuta | Hur mycket spelas | Bara per bolag, i portalen |
| Utbetalning | summa `returned_minor` | Förklarar resultatet | Som ovan |
| **Resultat** | insats minus utbetalning, per valuta | Tjänar vi på bolaget eller spelet | Som ovan, kallat "Netto" |
| Rundor | olika `round_id` | Används spelet | Som ovan |
| Aktiva spelare | olika `player_id` med minst en avräkning | Lever bolaget | Nej. Bara antal konton totalt. |
| Varav Scouts spelare | andel av insatsen vars spelarbolag är Scout | Drar bolaget egna spelare eller lånar det våra | Nej |
| Förändring | mot lika lång period före | Vem ska följas upp | Bara för 7 dagar |
| Öppna och pausade spel | antal, och vem som pausade | Öppna eller pausa | Utan "vem" |

Visa inte: antal dealers, klippluckor, skor, kort per sko, händelser per typ, teknisk status.

## 4. Förslag till ytan (Bedömning)

Tre menyval: **Översikt, Bolag, Konton**.

| Sida | Innehåll, uppifrån |
|---|---|
| Översikt | Fyra tal (insats, utbetalning, resultat, rundor) med förändring; aktiva spelare och Scout-andel; tabell per bolag sorterad på resultat; Väntar (bara pausat, inte publicerat, bolag utan scen) |
| Bolaget | Samma tal för bolaget; diagram per dag; spelen med resultat, öppna, pausa, ta bort; tilldelad scen; team; journal; skobevis per spel |
| Konton | Spelare (med bolag) och Personal |

Ord: "Resultat" i stället för "Netto", "Utbetalning" i stället för "Utbetalt", "Spel" i stället för "Spelbord" om det publicerade.

## 5. Fällor att inte flytta med

| Fälla i gamla koden | Följd | Gör så här | Källa |
|---|---|---|---|
| Rapporten läser bara bolagets nuvarande spelbord | Ett borttaget bords historik försvinner ur summan | Summera på spelets bolag; borttagna spel räknas | `A/lib/partner-data.mjs:246-247` |
| Rundor grupperas per bord, dag och valuta och adderas | En runda med två valutor räknas två gånger | Rundor räknas skilt från belopp | `A/lib/partner-game-readout.mjs:52-64, 93-94` |
| Högst 100 000 journalrader, 30 dagar, 3 minuters cache | Stora perioder blir avkortade | Läs `settlements` med index på bolag och tid | samma fil, rad 17-19 |
| 30 dagar jämförs aldrig: kräver 60, läser 30 | Förändringen saknas (räknat) | Fråga två perioder | `report-figures.mjs`, `reportChange` |
| Texten säger att demokrediter inte räknas; frågan har inget sådant villkor | Lovar mer än koden gör (läst, inte provat). Dagens plånbok är demopengar. | Skriv inte löftet utan ett fält som bär det | `reports.jsx`, `partner-game-readout.mjs:52-68` |
| Belopp visas utan decimaler | Små resultat ser ut som 0 | Ören räknas; visa två decimaler under 100 | `report-figures.mjs`, `formatMoney` |
| Aktiva spelare per bolag kan inte adderas | Scouts spelare finns hos flera bolag | Totalen räknas för sig | följer av målbilden |

## 6. Luckor i planen

| Lucka | Mitt val |
|---|---|
| Målbilden säger att Scout tilldelar scenen men inte på vilken yta. Sidan Får använda stryks. | Chefen, på bolagets sida |
| Datamodellens tabellrad för `settlements` har ett enda bolag; tillägget överst kräver två | Tillägget gäller. Utan det går Scout-andelen inte att räkna. |
| Ingen journal över alla bolag | Behövs inte i första versionen |
| Spelintegritet ligger under `chef/drift` i flyttlistan | Koden kan ligga där, men sidan nås från bolagets spel |
