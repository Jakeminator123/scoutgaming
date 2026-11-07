# Prov: slät grön bank för Standard 2 (7 november 2026)

Ägare: ledaren/Jakob. Syfte: svara på Jakobs fråga om den vitaktiga relingen ("gör alla pixlar likformigt gröna"). Lokalt prov, inget i produktionen, Blob eller jobbmotorn ändrat, inga repoändringar. Gallring: när beslutet om slät bank är taget räcker den här filen, `tabell-block05.md` och `bilder/`; `fabrik/` (61 MB) och `bank-slat/` kan raderas.

Kod som användes (läses ur huvudcheckouten `C:\Users\jakem\dev\scoutgaming`, main bc47b2a77): `inramningAv`, `referensKorrigering`, `korrigeringsGeometri`, `korrigeringsFilter`, `kantGront`, `bedomKorrigerad` (inramning.mjs), `blockNyckelbilder` (nyckelbilder.mjs, tak 5), Dealer Factory `cli.py keyframe/generate`. Egna skript i `skript/`.

## Kostnad

| Vad | Credits |
| --- | ---: |
| 6 referensbilder (gpt_image_2_5_flare + @identity, 3 med sko, 3 utan sko) | 42 |
| block_05 med den korrigerade släta referensbilden (aleph2, 96 rutor = 4 s) | 112 |
| block_05 med samma bild okorrigerad (aleph2, 4 s) | 112 |
| **Summa** | **266** (budget ~400) |

Briefen bad om två bilder och ett block. Jag tog fyra bilder och ett block till: två bilder per variant gav ingen säker jämförelse mot Mauds sex, och utan det okorrigerade blocket hade fråga (d) inte gått att besvara (blir skalan bättre av den släta källan, eller bara av korrigeringen?).

## 1. Slät bank (`bank-slat/`, gratis)

`skript/slata.py`. Spelets nyckel (`keyAlpha`, ordagrant i numpy, `skript/nyckel.py`) ger förgrunden (alfa > 0,02). Förgrundspixlar med **grön kulör** ((G − max(R,B)) / G > 0,25) räknas inte som dealer. Det gäller relingens vitaktiga högdager: tre små komponenter på rad 749 mellan händerna har alfa > 0, och det är just de "vitaktiga pixlarna" Jakob menar. Det gäller också armarnas och handens mörkgröna skuggor på bordet och bordets benskuggor under rad 1400. Kärnan utvidgas 3 px och lämnas orörd (dealerns kanter och kantpixlarnas grönspill). Allt annat blir bankens dukgrönt, rgb(34, 202, 68) i VILA.png och (33, 201, 68) i blocket (median av duken ovanför bordet).

Skon är ett konvext skal kring glaset (färgavstånd > 25 i skons ruta), utan relingsstumpen till vänster om x 785. I varianten **med sko** behålls skalet orört. **Utan sko** plattas det ut, och kortet i skon försvinner.

- `pose_references/VILA-slat-med-sko.png` (= `VILA.png`), `VILA-slat-utan-sko.png`, `REDO-slat-med-sko.png` (= `REDO.png`), `REDO-slat-utan-sko.png`
- `motion_blocks/block_05.mp4` (med sko, 87 rutor, PAOW-blockens codecprofil crf 12) och `block_05-utan-sko.mp4`. `plan.json` har bara block_05, `reling: null` och nya sha256. `bank-slat-utan-sko/plan.json` pekar på utan-sko-filerna.
- Bilder: `bilder/VILA-orig-med-utan-mask.png` (original, med sko, utan sko, mask: orört i full färg, skons skal lila), `VILA-slat-relingsrad.png`, `block05-slat-kalla-ark.png`, `kalla-r40-orig-mot-slat.png` (handens skugga på bordet borta, kortet kvar).

Kontroll med `inramningAv`:

| Bild | bordskant (styrka) | hjässa | fingrar | sko | snitt |
| --- | --- | ---: | ---: | ---: | ---: |
| VILA original | 737 (20) | 166 | 842 | 794 | 738 |
| VILA slät med sko | **null (0)** | 166 | 842 | 794 | 738 |
| VILA slät utan sko | **null (0)** | 166 | 842 | null | 738 |
| REDO original / slät med / utan sko | 738 (17) / null / null | 175 | 859 | 821 / 821 / 793\* | 818 |

\* Handen ligger vid skon i REDO och läses som sko. Blocket (var 4:e ruta, `matt-block05-*-kalla.jsonl`): relingen är null i 23/23 rutor, och hjässa, fingrar och sko är identiska med originalet. Undantaget är fingrar i ruta 40 och 44 (1087 → 1045 och 1145 → 1140), där handens skugga på bordet räknades som fingrar i originalet.

## 2. Referensbilder (Dealer Factory, `fabrik/maud-slat-*`)

Samma kommando som briefen (`--identity foto-maud.jpg`, beigt stickat), den släta VILA:n som @pose. Mätt med `inramningAv` (`matt-referensbilder-slat.jsonl`). Kanthopp = största radhopp i dukens G i sidokolumnerna, rad 600–1100 (en ritad bordskant syns här även under relingAv:s gräns 12). Halvt = halvgenomskinliga pixlar per 1 000 konturpixlar (`skript/analys.py`).

| Bild | reling | hjässa | fingrar | hjässa→fingrar (bank 676) | sko (bank 794) | kanthopp | halvt |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Banken VILA | 737 | 166 | 842 | 676 | 794 | 29 | 296 |
| Maud 1–6 (band) | 764–835 | 136–180 (median 166) | 877–941 (912) | 699–784 (758; +3…+16 %) | 811–899 | 15–35 | 265–337 |
| Slät med sko 1–3 | null (styrka 1–2) | 183–208 (199) | 913–949 (941) | **730–742 (741; +8…+10 %)** | 862–941 | 1,0–2,7 | 95–106 |
| Slät utan sko 1–3 | null (1–2) | 170–179 | 973–1079 | **803–900 (+19…+33 %)** | null / 928 / 999 | 8–21 | 134–175 |

- **Inget band kvar** i någon slät bild: relingAv mäter null, och med sko finns inget radhopp (≤ 2,7).
- **Figuren blir inte mindre.** Med sko ligger skalan något tätare än Mauds (spridning 12 px mot 85), men den är fortfarande 8–10 % för stor, och hela figuren ligger *lägre* (hjässa +17…+42, fingrar +71…+107 mot Mauds +35…+99). Utan sko blir det klart sämre: modellen zoomar in och hittar på saker själv. Den ritar en bordsyta (kanthopp 8–21), i bild 3 en stolsrygg och en svart sko (`bilder/referens-handrader.png`, `referensbilder-slat-alla.png`). Skon är alltså ett skalankare för bildmodellen och ska vara kvar.
- Hypotesen att figuren blir för lång för att bandet tolkas som bordskant håller inte. Bildmodellen gör Maud större med eller utan band, och skalan avgörs av modellen och fotot, inte av relingen.
- Nycklingen blir renare: halvt 95–106 mot 265–337, och lösa pixlar 0 mot 1,7–8,7 per 10 000.

## 3. block_05 ur den släta banken (`fabrik/maud-slat-block-korr`, `-okorr`)

Bästa släta bild: **med sko 2** (hjässa 183, fingrar 913). Kedjans egen referenskorrigering kördes lokalt med fingertopparna som ankare, eftersom relingen saknas (`skript/korrigera.mjs`). Skala 0,926 och flytt −17 gav hjässa 167, fingrar 843 och sko 795, och `bedomKorrigerad` godkände. Nyckelbilder enligt `blockNyckelbilder(plan, {VILA: 'referensbild'})`: VILA 0 s, 3,333 s och 3,583 s, källan förlängd 9 rutor till 4 s (`fabrik/nyckelbilder.json`). Samma källa och nyckelbilder kördes också med den okorrigerade bilden. Hela tabellen med var 4:e ruta finns i `tabell-block05.md`.

| | reling (23 rutor) | hjässa mot källan | fingrar mot källan | sko | kanthopp | halvt (median) | lösa (max /10 000) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Källa original | 737–738 | – | – | 793–823 | 21–36 | 338 | 3,4 |
| Block, korrigerad bild | **null i alla** | −8…+2 (median −4) | −8…+6 mot den släta källan (median 0) | 801 / 815–829 | **1,0–2,0** | 259 | 1,5 |
| Block, okorrigerad bild | **null i alla** | +16…+26 | +70…+82 i vila, 0 i givens nedre läge | 869 (bildens) | 2,0–4,0 | 217 | 1,4 |
| Empa pos5-iv (PAOW-band, levererad) | 737–740 (styrka 22–25) | | | 791–808 | 31–34 | 14–58\* | 0 |

\* Empas klipp är efterbehandlade (grön enhet, golvfix), så kantmåttet är inte jämförbart. Mauds riktiga block_05 finns inte på disk, så jämförelsen är mot Empa och mot källan.

Utsnitt (originalfärg ovanför och nycklat mot mörkgrått under, eller bredvid): `bilder/analys-{korr,okorr,kalla-orig,kalla-slat,empa-pos5-iv}-r*-{relingsrad,hander}.png` och arken `block05-korr-ark.png` och `block05-okorr-ark.png`.

### Svar

**(a) Ritar aleph2 en reling ändå?** Nej. Relingen är null i 46 av 46 uppmätta rutor och kanthoppet 1–4 mot källans 21–36 och Empas 31–34. Däremot ritar aleph2 en mycket svag bordsyta: en tonskiftning på cirka 2 G-nivåer vid rad ≈ 742, synlig i råbilden bredvid underarmarna. Den ligger långt under nyckelns gräns och syns inte efter nycklingen. I blocket med korrigerad bild ritade aleph2 också en svart **stolsrygg** till vänster om tröjan i ruta 20–68 (≈ 2 000–3 600 mörka förgrundspixlar, `skript/stol.py`; i det okorrigerade blocket 0). Den nycklas inte bort. Troligen kommer den från Astrids svarta kavaj i källan, som den lodrätt hoptryckta bilden inte täcker, och den har inget med släta pixlar att göra. Den måste fångas av klippkontrollen.

**(b) Blir nycklingen renare runt kroppen?** Ja, måttligt. Halvgenomskinliga kantpixlar per konturlängd är 217–259 mot källans 338, och lösa halvnycklade pixlar är nästan 0. Referensbilderna är tydligt renare (≈ 100 mot 265–337 med band). Inget grönt band eller skuggband följer längre med händerna över relingen.

**(c) Hur ser bottenkanten ut där relingen täckte?** Armarna och händerna slutar mot jämnt grönt. Efter nycklingen ser dealern ut att ha händerna på en osynlig yta, utan bordsskugga, och den svaga bordsytan försvinner i nyckeln. Undantag: i det okorrigerade blocket lägger aleph2 tillbaka en kort mörk skugga under den givande handen (ruta ≈ 40), och vid armbågarna finns enstaka mörka pixlar. I spelet bär bordet A:s egen reling kontaktlinjen, så fritt mot grönt är det vi vill ha.

**(d) Håller skalan bättre?** Skalan styrs helt av referensbilden, inte av den släta källan. Med den okorrigerade bilden (hjässa→fingrar 730) följer hela blocket bilden: hjässan ligger +16…+26 och fingrarna +70 i vila, och även skon flyttas till bildens 869. Med den korrigerade bilden följer blocket banken inom −8…+2 px (hjässa) och ±8 px (fingrar) i alla rutor, och relingen kan inte vandra eftersom den inte finns. Det som gör skillnad är alltså korrigeringen. Den släta källan tar bort konflikten mellan bild och källa vid bordskanten, men ändrar inte skalan.

## Rekommendation

**Delvis ja: slät bank för Standard 2 med skon kvar, för både posebilden och källblocken. Inte utan sko. Referenskorrigeringen är det som löser skalan och måste finnas kvar.** Den släta banken tar bort relingen ur bilder och klipp helt, ger renare nyckel och tar bort bordets skuggor. Den gör inte bildmodellens figur mindre: räkna med +8–10 % och en korrigering för varje dealer.

Det här behöver ändras i kedjan innan en slät bank kan ersätta astrid2-v1 (inget gjort här):

1. **Inramning utan reling** (`inramning.mjs`): `filmbankensLage` godtar i dag bankens VILA bara när relingen mäts (`ok`). Med slät VILA blir hjässa och fingrar null, och då nekas korrigeringen. Den behöver ta hjässa (166) och fingrar (842) ur VILA när banken anger att den saknar reling. `bedomInramning` och `matBild`/`matKlipp` underkänner "ingen tydlig reling i någon ruta". Där behövs samma prov på hjässa och fingrar som `bedomKorrigerad` redan gör för bilder, och skon (794) kan vara kvar som andra prov.
2. **Klippkontrollen** (`klippkontroll.mjs`, `relingsKorrigering`/`korrigeraKlipp`): den lodräta korrigeringen per ruta ankrar i relingen. Utan reling behövs ett annat ankare, till exempel hjässan eller halsen per ruta (spelets passning använder redan halsen när relingen saknas, `transformFor` i clip-fit-measure.mjs; skalan tas då ur huvudets bredd och höjd), med hänsyn till att hjässan rör sig i given.
3. **`plan.json reling`**: sätt `reling: null` (eller `{rad: 737, iBild: false}`). Raden 737 behövs fortfarande som bordets kontaktrad i placeringen (`TABLE_STANDARD.rail.row`, bord A), men den ska inte mätas i bilden. `bankensRelingsrad` faller då tillbaka på 737 som i dag.
4. **Grön enhet** (`gronenhet.mjs`, `gron_enhet.py`): skyddet för relingens mätkolumner behövs inte längre. Med slät källa är grön enhet nästan en no-op i duken, men den behövs kvar för det aleph2 själv ritar (svag bordsyta, skuggor).
5. **Ny spärr**: aleph2:s påhittade stolsrygg (mörk förgrund bakom dealerns sida som inte finns i källan) bör kontrolleras i klippkontrollen. Det gäller oavsett slät bank.
6. Bygg hela banken: `skript/slata.py video` på block_01–10 och `bild` på VILA/REDO (gratis, några minuter). Ny sha i `plan.json`, och uppladdning först efter beslut.

## Filer

`skript/` (slata.py, nyckel.py, mat.mjs, analys.py, stol.py, korrigera.mjs, nyckelbildplan.mjs, bankplan.mjs, fabrik.sh: läser RUNWAY_API_KEY ur rotens .env.local och skriver aldrig ut den), `logg/` (fabrikens körningar, task-id 3f504a97… korrigerad och dd8b805c… okorrigerad), `matt-*.jsonl`, `analys-*.jsonl`, `tabell-block05.md`, `referens/` (släta bilden före och efter korrigering).
