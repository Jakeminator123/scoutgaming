# Från /skapa till Admin: designöverlämning

**Läge 2026-11-07:** den manuella videostudion som beskrivs här (scenen, biblioteket, inspektören, tidslinjen och den dockade genereringen) är borttagen ur `apps/studio` (ytan heter nu Studio och ligger på `/studio`; `/skapa` var adressen till 7 november); kvar är sidan Ny dealer och exportläget. Dokumentet är en designreferens för Admins Miljöer, inte en beskrivning av något som finns att öppna. Tokens med `--vs-left`, `--vs-right`, `--vs-dock` och måttmarkeringarna finns inte längre i `studio.css`; skärmbilderna i återställningsmappen visar hur det såg ut.

Skriven 2026-11-05 av VIDEO-uppdraget för UI/UX-uppdraget. Jakob har godkänt studions design ([canvas](https://claude.ai/artifact/SGogHYjgNjFSbzucB7QAst), privat) och bett att Admin, särskilt Miljöer, tar in det som är bra i `/skapa`. Det här dokumentet är underlaget: tokens, mönster och fem regler. Det ändrar inte [designguiden](README.md); R3, R5 och R10 gäller som förut. Ett byte av Admins palett är Jakobs beslut, inte dokumentets.

Skärmbilder (bytes ligger utanför repot): `<förälder-till-repot>/scoutgaming-recovery/2026-11-05/skapa-design/01–07*.png`. Källan till tokens: `apps/studio/scene/studio.css` (`--vs-*`).

## 1. Tokens

| Roll | Token | Värde | Motsvarighet i Admin (`--sg-*`) |
| --- | --- | --- | --- |
| Sidbakgrund | `--vs-bg` | `#0D1714` | sidans ground |
| Panel, tre nivåer | `--vs-panel`, `--vs-panel-2`, `--vs-panel-3` | `#101C18`, `#13211D`, `#192B26` | ytor: sidomeny, kort, markerat kort |
| Linjer | `--vs-line`, `--vs-line-soft` | `#2A3D37`, `#22332E` | kanter, avdelare |
| Text | `--vs-text`, `--vs-muted`, `--vs-faint` | `#ECE7DC`, `#A3B3AB`, `#8A9C95` | brödtext, etiketter, hjälptext |
| Accent (primär knapp, markering, fokus) | `--vs-brass`, `--vs-brass-hover`, `--vs-on-brass`, `--vs-brass-line` | `#D1AE6A`, `#E6C98C`, `#1A140A`, `#5C4D2E` | lime i dag |
| Vald rad/flik | `--vs-selected` | `#1F3A2F` | |
| Status | `--vs-ok`/`--vs-ok-bg`, `--vs-warn`/`--vs-warn-bg`, `--vs-info`, `--vs-danger`, `--vs-live` | `#A9D8B0`/`#1F3A2A`, `#E6C98C`/`#3A3322`, `#9CC4E6`, `#F0A8A0`, `#7FB685` | chips: Uppmätt, Avvikelse, Ej verifierad, Fel, Lokal/Live |
| Fokus | `--vs-focus` | `#E6C98C` | `--sg-mark` |
| Typsnitt | `--vs-font-text`, `--vs-font-mono`, `--vs-font-logo` | Manrope · JetBrains Mono · Playfair Display | text · koordinater och id · bara logotyp |
| Radier | `--vs-radius`, `--vs-radius-lg` | 8 px, 12 px | kontroller · kort och paneler |
| Kontrollhöjd | `--vs-control` | 40 px | R2 |
| Spalter | `--vs-left`, `--vs-right`, `--vs-dock` | 280, 320, 540 px | bibliotek · inspektör · dockad panel |

Kontrast: text `#ECE7DC` på `#0D1714` ≈ 14:1, dämpad text `#A3B3AB` på `#13211D` ≈ 7:1, `#1A140A` på mässing ≈ 9:1. Alla över R5:s 4,5:1. Ljust läge finns inte i studion; görs paletten till Admin-tema måste ett ljust par definieras per token (R5).

Måttmarkeringar i scenen har egna tokens och ska inte återanvändas som UI-färger: kort `--vs-mark-card` (mässing), insats `--vs-mark-bet` (text), dealer `--vs-mark-dealer` (blå), filmade positioner `--vs-mark-position` (rosa), stol `--vs-mark-chair`, kontaktrad `--vs-contact`.

## 2. Mönster som fungerar i /skapa

1. **En arbetsyta, fyra zoner.** Bibliotek till vänster (flikar per materialtyp, kort med miniatyr, V3-märke och status), scenen i mitten med lagerknappar under, inspektör till höger med det valda lagrets fält, tidslinje nederst. Allt om ett objekt syns samtidigt; inga dialoger för det vanliga. (Bild 01, 07.)
2. **Förhandsvisning med riktiga lager, inte ikoner.** Bakgrund → stol → bord → dealer → bordsremsa ritas som i spelet. Ögon-knappen per lager tänder och släcker. *Visa mått* lägger ankare, kortplatser, insatsrutor, dealerpunkt och kontaktrad ovanpå med sina tokens. (Bild 01, 04.)
3. **Koordinater är fält, och fält är klickbara i scenen.** Inspektörens *Var korten landar* listar plats 1–7 med kort och insats per vy; klick på raden markerar platsen i scenen, drag i scenen uppdaterar raden. Spara-knappen skriver exakt den fil som visas under knappen (`coordinates/tables/<id>.json`). (Bild 04.)
4. **Steglist med fack och poskedja.** Tidslinjen visar klippkartans fack som block, med variantens suffix (bas, -i, -v, -iv) och poserna VILA/REDO per block. Ett brott i kedjan markeras på blocket och får en rad text. Klick på ett block sätter sammanhanget för generering. (Bild 03.)
5. **Dockad panel i stället för modal.** *Generera* öppnas som egen kolumn från 1800 px och som ark över inspektören på smalare skärm, förifylld från valt lager, fack och plats. Panelen visar modell, pris, referenser och exakt JSON innan något skickas; betalt anrop kräver bekräftelse. Esc och Stäng återställer fokus. (Bild 02, 05.)
6. **Ärliga tillstånd.** Saknad modell, avstängd funktion, dagsgräns, okänt utfall (task-id visas) och "placering ej verifierad" är egna tillstånd med serverns text, aldrig en knapp som inte gör något. V3-status visas som chips: sha256 stämmer · mått stämmer · placering ej verifierad.
7. **Knappraden.** En primär mässingsknapp per vy (Spara koordinater, Skicka till Runway, Exportera video), sekundära med kant, ghost för flikar. Primärknappen står sist i raden eller längst ned i panelen.
8. **Mono för identiteter.** Id, sha, pixelvärden och sökvägar i JetBrains Mono; etiketter i Manrope. Det skiljer data från ord utan färg (R10).

## 3. Fem regler för Admins Miljöer och Dealer › Miljö

1. **Visa miljön som den spelas.** Miljöeditorn ritar bakgrund, stol, bord och dealerns VILA-ruta i spelets lagerordning och mått (1920×1080 och 1080×1920), med *Visa mått* för kortplatser, insatsrutor och kontaktrad. Ingen lista av filer utan bild.
2. **Ett ställe per objekt.** Bakgrund, bord, stol och dealerns underlag väljs i ett bibliotek med samma kortmönster (miniatyr, V3-märke, status, "används av"). Inga parallella uppladdningsvägar i samma vy; den äldre vägen visas som "Äldre" med ursprungschip.
3. **Koordinater redigeras i bilden och i fält, och sparas till en namngiven version.** Dra platser i förhandsvisningen eller skriv värden; knappen säger vad som sparas (versionens namn eller spelbordets namn). Varje ändrad del ger en ny miljöversion, aldrig en ändrad gammal.
4. **Tillstånd före knapp.** Saknas en del (ingen stol, ingen uppmätt passning, modell saknas) visas tillståndet med vad som saknas och vad som gör att det kommer; knappen för nästa steg visas först när den fungerar (R3).
5. **Samma tokens överallt.** Panelnivåer, linjer, chips, radier och 40 px-kontroller från tabellen ovan, via `--sg-*` när Jakob valt tema. Accentfärgen är en token; byts den gäller R1 (en primär per vy) och R5 (kontrast i båda lägena) oförändrat.

## 4. Vad som inte flyttas

- Mässingspaletten som Admins standard: Jakobs beslut; tills dess är dokumentet en mappning mot `--sg-*`.
- Studions Runway-journal och Blob-prefix `croupier/skapa/`: verktygsutkast, inte produktregister ([BLOB-NEON](../storage/BLOB-NEON.md)).
- Geometrin (G5): kortplatser och landningar ägs av dealerflödet; Admin ritar och redigerar fälten, motorn mäter.
