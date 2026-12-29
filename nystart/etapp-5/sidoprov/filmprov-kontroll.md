# Kontroll av filmprovet

**Slutsats: rapportens huvudpåståenden stämmer i Edge på datorn.** Filmen spelas genomskinligt, korten ritas under den, skarvarna mäts rätt, de tre lägena går och 3D-provet fungerar. Två saker saknades i rapporten: ett hack i dealerns ärm, och att kortet ligger i själva filmen under första delen av varje giv. Ingen riktig telefon är provad.

Provat 29 december 2026 i Edge utan fönster, 390 × 844, täthet 3 (2 i 3D-provet och funktionsproven), RTX 3060. Processorn var belagd till 77 % vid en avläsning efter den första mätningen.

## Det som stämde

| Påstående | Min kontroll (mätt) |
|---|---|
| Filmen spelas utan tappade rutor | 0–1 tappad av 490–492 per läge, två körningar. En egen räknare direkt på videoelementen gav samma antal i den ena. |
| Skarven mäts och är utan paus | 10 skarvar per läge, längst 42 ms |
| Tidig framställning ger paus | 24 rutor (1 s) före: 6 av 10 skarvar tog 275–292 ms. 30 rutor före: 7 av 10 tog cirka 267 ms. Förvalet 18 rutor: ingen över 42 ms. |
| Bakgrunden är genomskinlig | Hörnet skiljer 0 av 255, dealern 184–200. På skärmbilderna syns rum, bord och sko runt dealern, utan ruta. |
| Kortet ligger under handen | Åtta stoppade rutor i två givar: fingrarna täcker kortet och kortet ligger kvar efter släppet |
| Tre lägen | Alla tre spelar. *Stående* fyller skärmen. Att vrida telefonen mitt i provet fungerar. |
| 3D-provet | 117–118 bilder/s med och utan skugga. Gamla `server.mjs` på 4390 fungerar. |
| Funktionsproven | 5 av 5, omkörda |
| Filstorlekar, format, 988 punkters bredd, 37 MB för 87 klipp | Stämmer mot filerna och omräkning |
| Casino oförändrat | Inga ändringar i Git |

## Det som inte stämde eller saknades

| Fynd | Tal | Betyder |
|---|---|---|
| **Dealerns ärm har ett fyrkantigt hack vid armbågen.** Det finns redan i casinos `giv.mp4`, i både bild och mask. | 34 av 333 rutor, i fem av sju klipp (räknat) | Inget fel på formatet eller telefonen. Masken måste göras om innan klippen används på riktigt. Sidans maskprov ser det inte, eftersom det bara mäter två hörn och dealerns bröst. |
| **Kortet är inte 3D hela vägen.** Fram till ruta 18–20 är kortet inspelat i filmen. Sedan tar 3D-kortet över. | 18–20 av 49–50 rutor per giv (räknat) | Rapporten säger att kortet ska följa handen, men provet visar det bara från bytet och framåt. Rutan före bytet hade en turkos kant på kortet i en av två givar. |
| **Talen med strypt processor går inte att upprepa.** | *Utsnitt*, 4 gånger: 1,6 % tappade mot 6,7 %. 6 gånger: 0,8 % mot 14,0 %. | Rapporten kallar dem osäkra, och det är rätt. Använd dem inte till beslut. |

## Rättat i telefonprov

| Fil | Ändring |
|---|---|
| `sida-film/index.html` | En mening om hacket i ärmen, så att det inte tas för ett fel på telefonen |
| `sida-film/film.mjs` | Ett klipp som inte går att hämta ger nu ett svenskt fel med filens namn, i stället för *Failed to fetch* |

Efter ändringarna kördes de tre filmlägena och det saknade klippet igen, utan fel. De fem funktionsproven kördes före ändringarna.

## Inte kontrollerat

- Riktig telefon, Safari och `--telefon` över nätet.
- Talen 279 och 997 ms för kort som byggs sent. Den gamla koden finns inte kvar att mäta.
- Att 3D-provets filer är orörda är bara bedömt på filernas datum, som är äldre än filmprovet.
- Strypning med 10 Mbit/s kördes inte om. Rapportens tal stämmer med dess egen mätfil.

Mina skärmbilder störde mätningen (stopp på 0,2–0,6 s), så talen ovan kommer från körningar utan bilder. Bilderna är raderade och servern är stoppad.
