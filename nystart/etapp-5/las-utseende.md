# Casinos utseende: det som följer med till `visning/utseende`

**Slutsats:** Casino har inte ett utseende utan fyra. Ta **bläck och lime** (webbens) för färg, typsnitt och form, och **grå studions komponenter** för knappar, fält, dialoger och lägen. Det blir en uppsättning tokens, bara mörk. Tabeller finns inte som komponent och får byggas ny.

Läst på casino `27cce132d`. Sökvägarna nedan gäller casinos rot.

| Förkortning | Fil |
|---|---|
| G | `visningen/app/globals.css` |
| VUI | `visningen/components/ui/` |
| S | `studion/sidor/app/globals.css` |
| SUI | `studion/sidor/components/ui/` |

## 1. De fyra utseendena

| Utseende | Var | Färg och typsnitt | Teknik | Vad det ger |
|---|---|---|---|---|
| Visningen | `visningen/` (G) | bläck och lime, filt och guld; Space Grotesk, Inter, JetBrains Mono | Tailwind 4, shadcn-form, Radix | **tokens**, typsnitt, kort, flikar, tom yta |
| Grå studion | `studion/sidor/` (S) | grafit och mässing; datorns Segoe UI | Tailwind 4, egna delar, Radix | **komponenterna** och reglerna för hur de används (S:47-58) |
| Webben | `studion/webb/*.css` | bläck och lime; samma typsnitt | ren CSS, fem filer, 87 kB (mätt) | **stämningen**: pillerknappar, stora rubriker, scen bakom glas |
| Entrén | `studion/entre/entre.css` | som webben, egna namn (`--grund`, `--ink`) | ren CSS under `#entre` | inget eget att ta |

Val: målbilden säger "casinos färger, typsnitt och knappar". Lime och de tre typsnitten är gemensamma för det besökaren ser. Mässingen och Segoe UI hör till ett lokalt verktyg; Segoe finns inte på telefon.

## 2. Tokens

### Färger (en uppsättning)

Kontrast är räknad enligt WCAG mot `bakgrund` om inget annat sägs.

| Token | Värde | Till | Kontrast (räknat) | Källa |
|---|---|---|---:|---|
| bakgrund | `#0a0b0d` | sidan | – | G:13 |
| yta | `#121418` | kort, paneler | – | G:15 |
| upphöjd | `#1f252e` | popover, sekundär knapp, hovring | – | G:17,21 |
| dämpad yta | `#15181d` | flikrad, mätare | – | G:23 |
| text | `#f2f1ed` | all text | 17,4 | G:14 |
| svag text | `#a3a59f` | hjälprad, etikett | 7,9 | G:24 |
| linje | `#26292d` | hårlinjer, kortkant | 1,3 (bara dekor) | G:28 |
| fältkant | **`#697380` (ny)** | fält, val, kryss | 4,1; 3,2 mot upphöjd | casinos `#2a2f37` (G:29) ger 1,5 |
| accent | `#d6ff3a` | huvudknapp, vald flik, fokus | 17,1 | G:31 |
| på accent | `#0a0b0d` | text på lime | 17,1 | G:32 |
| godkänt | `#6ad48f` | klart, vinst | – | G:34 |
| varning | `#ffc46b` | väntar, kostar pengar | 11,7 mot yta | G:33 |
| fel | `#ffb4ac` | fel, radera | 10,9 mot yta | G:27 |
| bordsgrön | `#123a30` | bordet, aldrig knappar | – | G:35 |

Regel att ta med (S:48-54): accenten betyder "valt" och "nästa steg", aldrig hur något står till. En vy har en huvudknapp. Grönt, gult och rött är bara omdömen.

### Typsnitt och storlekar

| Roll | Värde | Källa |
|---|---|---|
| Rubrik | Space Grotesk, 500; h1 och h2: spärrning −0,035em, radhöjd 0,98 | G:98, G:129-130 |
| Text | Inter | G:97 |
| Etikett, tal i versaler | JetBrains Mono | G:99; `visningen/components/varumarke.tsx:72-74` |
| Tryck på filten | Big Shoulders 700, spärrning 0,06em. Läggs hos bordet, inte i gränssnittet | G:197 |
| Skala (px/radhöjd) | 11/14, 12/16, 13/18, **14/20 (bas)**, 15/22, 17/24, 20/28, 26/32 | S:93-108 |
| Sidrubrik | 40 till 56 px, flytande `clamp()`; inte de 112 px som visningen har | `visningen/components/borden-vy.tsx:58` |
| Siffror | `tabular-nums` på hela sidan | S:171 |
| Filer | 4 woff2, 450 kB (mätt), OFL-licens bredvid. Inter är 350 kB: ta latinska delmängden | `visningen/app/fonts/`; `visningen/app/layout.tsx:11-14` |

### Avstånd, former, djup

| Token | Värde | Källa |
|---|---|---|
| Rutnät | 4 px; stegen 4, 8, 12, 16, 24, 32, 48 | S:42 |
| Mellan delar på en sida | 48 px, luft och rubrik i stället för rutor | S:56-57; SUI `Section.tsx:25-32` |
| Radier | 6 (märke, tangent), 8 (knapp, fält), 12 (kort), 16 (dialog), helrund (piller) | S:110-114 |
| Sidbredd | 1280 px, sidmarginal 16 px, 24 från 640 px | `visningen/components/borden-vy.tsx:54` |
| Skuggor | popover, sidopanel, ljus överkant på ytor | S:116-118 |
| Pekyta | minst 44 px vid pekskärm | `studion/webb/portal.css:25`; S:11-13 (mönstret) |

Visningens radie (bas 6 px, G:12) går inte ihop med dess egna kort på 16 px. Studions skala används.

## 3. Komponenter

"Återkommer" = antal filer i samma del som importerar komponenten (mätt).

| Komponent | Ta från | Återkommer | Kommentar |
|---|---|---:|---|
| Knapp (primär, sekundär, tyst, fara; sm, md, lg; laddar) | SUI `Button.tsx:8-32` | 5 (+5 i visningen) | färgerna byts till lime; höjder 28, 32, 40 px, minst 44 vid pek |
| Ikonknapp | SUI `IconButton.tsx:12-48` | 4 | namn krävs, blir också tipstext |
| Länk som knapp | SUI `Button.tsx:35-36` | – | ersätter de handskrivna länkarna i visningen |
| Kort och panel | SUI `Card.tsx:6-60` | 2 (+2) | panel bara för ett eget föremål, aldrig ruta i ruta |
| Sektion och överrad | SUI `Section.tsx:10-40` | 1 | sidans grundindelning; används av alla nya ytor |
| Märke (ton) | SUI `Badge.tsx:6-40` | 2 (+5) | tonerna: neutral, ok, väntar, fel |
| Textfält, textruta | SUI `TextField.tsx:8-98` | 2 | etikett, hjälp, fel, teckenräknare |
| Rullista | SUI `Select.tsx:14-94` | 1 | |
| Av och på | SUI `Switch.tsx:8-71` | 1 | |
| Segmentval | SUI `SegmentedControl.tsx:11-82` | 2 | ersätter även visningens `toggle-group` och piller-filter |
| Flikar | SUI `Tabs.tsx:10-77` | 1 (+1) | linje under vald flik |
| Dialog och sidopanel | SUI `Dialog.tsx:23-100` | 2 (+2) | en för båda; visningens `sheet` behövs inte |
| Toast | SUI `Toast.tsx:25-83` | 3 (+1) | egen kod; `sonner` behövs inte. Placeringen `left-[92px]` tas bort |
| Tipstext | SUI `Tooltip.tsx:9-54` | 4 | |
| Tom, fel, skelett | SUI `States.tsx:11-118` | 2 | "Det gick inte" + "Försök igen" |
| Snurra, mätare | SUI `Spinner.tsx`, `Meter.tsx:30-38` | 3, 1 | |
| Valkort (rubrik + rad + ikon) | VUI `questionnaire.tsx:54-67`; `studion/webb/publik.css:36-46` | 2 mönster | **rollvalet** chef eller utvecklare: två stora kort |
| Stegrad (fem steg) | VUI `questionnaire.tsx:43-45`; VUI `trace.tsx:12-38` | 1 | studions fem steg; bara strecken och raderna, inte frågeformuläret |
| Listrad | VUI `item.tsx:8-37` | 2 | bolagets spel och team |
| Stort tal med etikett | `visningen/components/borden-vy.tsx:63-70` | 2 vyer | chefens och bolagets nyckeltal |
| Etikett `//` | `varumarke.tsx:72-74` | 9 användningar i visningen (mätt) | valfri; bara på entrén |
| Märke och ordmärke | `visningen/components/varumarke.tsx:8-70` | sidhuvud, sidfot, filt | bara Scouts egen lobby, inte bolagens |
| Hopslagning av klasser | SUI `cn.ts` | alla | räcker för `klassnamn.ts`; scoutgamings `cn` behövs inte (NOTER rad 12) |

### Tabell: finns inte, byggs ny

| Fråga | Svar |
|---|---|
| Vad finns | 5 handskrivna `<table>` i studion, 0 komponenter (mätt): `calls/CallsView.tsx:164`, `karta/Vald.tsx:116`, `measures/MeasureText.tsx:25`, `prata/PrataView.tsx:304`, `skapa/SkapaView.tsx:248` (under `studion/sidor/components/`) |
| Gemensamt | `w-full`, 14 px, `tabular-nums` |
| Ny `Tabell` | hårlinje mellan rader (S:56), rubrik som överrad, tal högerställda, egen sidrullning i telefon, ett valutablock per tabell |
| Diagram | inget i casino; chefens översikt börjar med tal och tabell |

## 4. Sidans stomme, rörelse och mörkt läge

| Sak | Värde | Källa |
|---|---|---|
| Sidhuvud | klistrat, 64 px, 75 % bakgrund med oskärpa, linje under | `visningen/components/site-header.tsx:29-30` |
| Sidrubrik i arbetsvy | 56 px rad med titel, läge, knappar | `studion/sidor/components/shell/Page.tsx:30-41` |
| Vänstermeny | bara studion; ikoner under 1100 px | S:66; `shell/Rail.tsx` |
| Fokus | 2 px accent, 2 px utanför, bara tangentbord | S:179-186 |
| Tider | 120 ms ut, 160 ms in, 220 till 240 ms panel och toast | S:122-127 |
| Kurva | `cubic-bezier(0.2, 0.8, 0.2, 1)` | S:120 |
| Rörelser att ta | tona in, poppa in, panel in och ut, toast in, skimmer | S:130-157 |
| Minskad rörelse | allt till 0,01 ms | S:202-210 |
| Mörkt läge | `color-scheme: dark`, ingen växlare | S:162; G:11-41 |

**Mörkt läge, avgjort:** bara mörkt. Casino har inget ljust läge och ingen följning av datorns val (mätt: inga träffar på `prefers-color-scheme`); enda ljusa stället är ett band på en startsida (G:213-220). Scoutgamings ljusa läge (`packages/ui/tokens.css:81-126` i gamla koden) flyttas inte, eftersom utseendet ska komma från casino. Med tokens kan det läggas till senare.

**Krav som casino inte uppfyller i dag** (KRAV.md 17 och 18):

| Krav | Läget | Åtgärd |
|---|---|---|
| Markeringar minst 3:1 | fältkant 1,5 (räknat) | ny fältkant ovan |
| Tvingade färger | 0 träffar på `forced-colors` (mätt) | lägg till fokus och vald-markering för det läget, med webbläsarprov |
| Kontrast ovanpå bilder | text ligger på toningar, omätt | prov i lobbyn |

## 5. Engångslösningar

| Sak | Källa | Varför engångs | Gör så här |
|---|---|---|---|
| Lobbyns glasbord, bokstavsanimation, muslutning | `studion/webb/lobby.css:14-50` | en sida | får flyttas med lobbyns vy till `ytor/webb`, inte till utseendet |
| Filmbordets glasreglage, chips | `studion/webb/bordet.css` | en sida; 82 olika hexfärger (mätt) | klienten skrivs om med tokens |
| Spelets marker, ringar, skyltar | S:286-419 | hör till bordet | `spel/blackjack/klient`; markernas färger hör ihop med 3D-markerna |
| Foajé, filmrad, skanningsprov | `studion/webb/portal.css` | en sida; 60 hexfärger (mätt) | bara konton, fält och rader har motsvarigheter ovan |

## 6. Det som inte följer med

| Följer inte med | Källa | Skäl |
|---|---|---|
| Temat filt och guld, `data-sida`, startskriptet | G:43-64; `visningen/app/layout.tsx:17-29` | två teman ger dubbla prov; rollvalet skiljer redan ytorna |
| Ridån mellan sidor | G:182-190 | 0,8 s väntan för att dölja temabytet |
| Grafit och mässing, Segoe, Cascadia | S:61-91 | verktygets eget utseende; ersätts av tokens ovan |
| Kortvändning, glans, tänt snedstreck, rutnät, ljusband | G:153-220; kopia i `studion/sidor/app/visningen/visningen.css` | visningsdemons effekter |
| `BorderBeam`, `NumberTicker` | `visningen/components/effekter/` | pynt, en till två användare; uppräknande pengabelopp vilseleder |
| `questionnaire` som helhet, `hover-card`, `kbd`-hjälp, `button-group` | VUI | en användare eller tangentbordspynt |
| Fem CSS-filers globala klasser (`.primar`, `.entre`, `.publik`) | `studion/webb/`, `studion/entre/` | samma knapp skriven minst tre gånger (`portal.css:35`, `publik.css:10`, `entre.css:27`) |
| Tekniska ord och demotexter ("Demo", "repot", krediter, "Källa: …") | `borden-vy.tsx:128-130`, `start-vy.tsx` | inga tekniska ord |
| Personers namn, ansikten, demodata, bilder och film | `visningen/lib/data.ts`, vyerna | publikt repo; medier ligger i Blob |
| Importkarta, `<base>`, flikskriptet | `studion/sidor/app/layout.tsx:25-49` | hör till den lokala labbservern |

## 7. Avgjort här

| Fråga | Val | Skäl |
|---|---|---|
| Studions accent | lime, samma som resten | en uppsättning; ytorna är neutrala nog för att inte färga 3D-bilden (omätt, titta i webbläsare) |
| Täthet | en komponentuppsättning; `md` i studion, `lg` i spelarens och bolagets yta | få val, förval |
| Bibliotek | `@radix-ui` dialog, select, tooltip; `clsx`, `tailwind-merge`, `lucide-react`; Tailwind 4 | det studion redan kör (`studion/sidor/package.json`); nya beroenden går i egen PR |
| Bolagets eget utseende | inget | enklare yta; bara namn och scen skiljer |
| Arbetets storlek | cirka 18 komponenter, 1 ny (tabell) (skattat) | SUI och VUI:s källor är tillsammans 68 kB (mätt), allt tas inte |
