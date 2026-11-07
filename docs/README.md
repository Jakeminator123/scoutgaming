# Dokument

Börja i [START-HERE](../START-HERE.md); arbetsreglerna står i [AGENTS](../AGENTS.md). Välj sakguide efter frågan. Planer beskriver kvarvarande uppdrag, inte frysta mappar eller UI-layouter.

## Läge och arbete

| Fråga | Dokument | Uppdateras |
| --- | --- | --- |
| Vad händer nu? | [NEXT-AGENT](NEXT-AGENT.md) | Vid överlämning |
| Organisationsarbete och verifiering | [KORPLAN-v2](plans/organisation/KORPLAN-v2.md) | Vid ny tilldelning, beslut eller verifiering |
| Vem som samordnar vad: Jakob, Emil och Kevin | [ARBETSFÖRDELNING](plans/ARBETSFÖRDELNING.md) | När Jakob ändrar fördelningen |
| Föreslagna och uppskjutna uppdrag | [Framtida planer](plans/framtida/README.md) | När ett uppdrag väljs, omprövas eller avslutas |
| UI/UX för alla ytor: kvarvarande fynd, målbild för det ogjorda och PR-ordning | [UI-UX](plans/UI-UX.md) | Per levererad UI/UX-PR; raderas när PR 2–8 är mergade och reglerna står i guiden |

## Produkt och kontrakt

| Fråga | Dokument | Uppdateras |
| --- | --- | --- |
| Vad orden betyder i UI, dokument och kod | [ordlistan](TERMINOLOGI.md), repots enda | När ett begrepp eller dess kodnamn ändras |
| Ny Admin i tre steg: nivå 2 som förlaga, nivå 1 byggd på den, det gamla raderas; de sex orden | [ADMIN-NY](plans/ADMIN-NY.md) | Aktivt uppdrag: per levererat steg; raderas när steg 3 är klart |
| Arbetssteg i Admin | [användarguiden](../apps/admin/docs/README.md) och Admins Hjälp `/admin/guide` | När flöde eller betydelse ändras |
| Studio (`/studio`, skapandeytan): sidan Ny dealer, biblioteket för snabblägets steg och vad som revs ur videostudion | [appens guide](../apps/studio/README.md) | När sidan, biblioteket eller exportläget ändras |
| Lagring och uppspelning av dealermedia | [runtimeguiden](media/PRESENTATION-RUNTIME.md) | När kodens kontrakt ändras |
| Hur en ny dealer skapas: foto → referensbild → klipp → Admin → tal → spelbord; modellerna, formaten, kontrollerna och kostnaden | [dealerkedjan](media/DEALERKEDJAN.md) | När en modell, ett format, en kontroll eller ett pris i kedjan ändras |
| Blackjack, roulette, slumpgeneratorn och Partner-API | [games/](games/README.md) | När regler, format eller API ändras |
| Admins klientbygge, UI-kit och tema | [klientguiden](../apps/admin/client/README.md#ui-tema-och-kontrakt), [partnerguiden](../apps/admin/components/partner/README.md) | I samma PR som implementationen ändras |
| UI-regler (R1–R10, G1–G9), tokens, ljust och mörkt läge och UI-kontrollen | [designguiden](design/README.md) | När en regel, token eller kontrollen ändras |
| AI och OpenClaw | [AI/](AI/README.md), [OpenClaw](AI/openclaw/README.md) med källindex, dashboard, deployment och produkttal | När modellflöde eller tjänst ändras |

## Drift och miljö

| Fråga | Dokument | Uppdateras |
| --- | --- | --- |
| Molnväg, merge och release | [CLOUD-DELIVERY](operations/CLOUD-DELIVERY.md), [Render V3](../ops/cloud/RENDER-V3.md), [molnindex](../ops/cloud/README.md), [byggkontext](../ops/cloud/CONTAINER-CONTEXT.md) | När driftvägen ändras |
| Backup och återställning | [ENVIRONMENT-RESTORATION](operations/ENVIRONMENT-RESTORATION.md) | När återställningsvägen ändras |
| Miljövariabler, aldrig värden | [ENVIRONMENT-VARIABLES](operations/ENVIRONMENT-VARIABLES.md), [maskinläsbart register](environment-variables.json) | I samma leverans som en variabel ändras |
| Databasroller: migrator, app och läsroll | [DATABASE-ROLES](operations/DATABASE-ROLES.md) | När en tabell, en skrivväg eller ett rollnamn ändras |
| Neon och Blob | [BLOB-NEON](storage/BLOB-NEON.md) | När schema eller lagringskontrakt ändras |
| Paows bank och GPU-körning | [PAOW-BANK-KORNING](media/PAOW-BANK-KORNING.md), [kvittomall](media/PAOW-BANK-ACCEPTANCE.template.json) | När verktyg eller endpointmall ändras; kvittomallen är inget genomfört prov |
| F11: överlapp, återanslutning och releasevillkor | [F11-DRIFTKVITTO](plans/organisation/F11-DRIFTKVITTO.md) | Vid nytt relevant prov; behåll medan releasebeslutet använder bevisen |

## Sakplaner

Kontrollera kvarvarande delar mot aktuell kod före start. Genomförda steg och daterade filhänvisningar beställer inget nytt arbete. Bevara kontrakt i sakguiden och radera planen när dess återstående syfte är uppfyllt.

| Område | Dokument | Varför det finns kvar |
| --- | --- | --- |
| Bolagsbindning för nycklar och spelare | [API-kontraktet](games/partner-api.md#company-binding), [restarbetet](plans/organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) | 012/014 och skapvägarna är ännu inte fullt kravhöjda. Kontrakt och arbete har varsin befintlig hemvist. |
| Tal, röst och läppsynk | [Rörligt tal och talklipp i Admin](plans/RORLIGT-TAL-ADMIN.md), [tidigare TALKEDJA](plans/TALKEDJA.md), [RunPod-underlag](media/TALKEDJA-RUNPOD.md) | Aktivt uppdrag: generell dealerförberedelse, isolerad taldrift och skapade talklipp. Tidigare pausade delmål omprövas mot aktuell kod; daterade prov är inte aktuell drift- eller läppsynkacceptans. |
| Kontrollerad avveckling av data och media | [Lagringsguiden](storage/BLOB-NEON.md#avveckling-av-produktdata-och-original), [uppdragets avgränsning](plans/organisation/KORPLAN-v2.md#data-och-medieavveckling) | Aktuella konsumenter, frysta revisioner och verifierbar återgång före den avgränsade dataåtgärden. |
| Beställd Git-utredning och möjligt repo-byte | [historikmätning](incidents/2026-10-31-repository-history.md), [övergångsplan](incidents/2026-10-31-clean-repository-plan.md) | Beslutsunderlag för ett fortfarande separat repo-byte, inte en utförd flytt. |
| Ren produktion på `main`: nystart av produktdata, läckan i previewprojektet, uppladdning från noll, UI/UX och ord, avveckling | [REN-PRODUKTION](plans/REN-PRODUKTION.md) | Jakobs beslut 2026-11-04. Gäller före MILJOER; inget steg är genomfört i molnet förrän kvittot finns och START-HERE uppdaterats. |
| Tre miljöer: `main`, `preview`, `dev` | [MILJOER](plans/MILJOER.md) | Parkerad 2026-11-04 av REN-PRODUKTION. Stegordning, kommandon och Jakobs ja-punkter återanvänds när preprod eller dev återupptas. |

## Struktur

`operations/` samlar drift, återställning och miljökontrakt. `media/` samlar
presentationsruntime, bankkörning och GPU-underlag; övriga sakområden framgår
av tabellerna ovan. Roten innehåller bara detta index, den aktuella
överlämningen, ordlistan `TERMINOLOGI.md` och `environment-variables.json`.
JSON-registret ligger kvar som stabil maskiningång för miljökontrollen; det är
inte en proseguide.

## Underhåll

- Kör `node tools/check-documentation.mjs` för relativa länkar till Git-spårade mål och Markdownankare (`--json` ger feldata). Dokumentations-CI och kontraktssviten kör kontrollen; pre-commit använder `--cached` för commitens eget index. Kontrollen läser också funktionsmapparnas README-filer. Det ger inget automatiskt CI-/merge-undantag: den separat granskade klassningen i `tools/documentation-paths.mjs` styr det. Kontrollen bedömer inte saktextens aktualitet.
- Uppdatera befintlig sakguide. Nya dokument får en tydlig ingång här eller i ett områdesindex.
- Radera förbrukade planer, dubbletter och kvitton med uppdaterade hänvisningar. Git och PR:er bär historiken; ingen extra raderingsliggare eller historikmapp behövs. Hitta äldre innehåll med `git log origin/main -- <sökväg>` och `git show <sha>:<sökväg>`. Kontrollera även aktuell `origin/preview` när konsumenter bedöms.
- Ett aktivt kontrakt eller releasebeslut får behålla sitt nödvändiga bevis. En gammal länk ensam motiverar ingen dokumentdubblett.
- Dokument följer den generella filgränsen 1 MiB och den exakta, krympande undantagslistan (`tools/check-repo-limits.mjs`). Aktualitet och lämpligt omfång granskas efter innehåll; håll överlämningar korta och ersätt inaktuella avsnitt.
- Det finns ingen generell gräns för antal kodrader. Filgränsen skyddar Git från stora objekt; den bestämmer inte hur funktioner ska delas. Bedöm ansvar och konsumenter före en uppdelning. Ett motiverat storleksundantag granskas i PR och är inget bevarandekrav för filen.
- Den som ändrar ett kontrakt ansvarar för dess sakguide i samma PR. Granskaren kontrollerar konsument, beteendeprov och kvarvarande påståenden; ingen fast personägare här ersätter uppdragets tilldelning.
- Datum, gröna länkar och godkända storleksgränser bevisar inte att textens sakuppgifter stämmer. Daterade mätningar behåller datum och version; förnya underlaget före ett beslut som använder det.

### Regel- och undantagsfiler

Repots arbetsregler och undantag har en gemensam ingång här. Filerna ligger i `tools/`, med egna format och kontroller för respektive ansvar. Produktens exempelvis vilopolicyer hör i stället till sina produktkontrakt.

| Ansvar | Källa | Kontroll och omfattning |
| --- | --- | --- |
| Stora Git-filer | [repo-limits-allowlist.json](../tools/repo-limits-allowlist.json) | [check-repo-limits.mjs](../tools/check-repo-limits.mjs): exakt sökväg, storlek och motivering. Radera posten när filen tas bort eller hamnar under gränsen. |
| Testhjälpare och uttryckliga opt-in-prov | [orphan-tests-exceptions.json](../tools/orphan-tests-exceptions.json) | [check-orphan-tests.mjs](../tools/check-orphan-tests.mjs): klassning och konkret anropare; inget generellt undantag från beteendeprov. |
| Brancher och leveransägarskap | [repository-policy.json](../tools/repository-policy.json) | Push- och mergeverktygen läser den betrodda policyn; den styr branchskydd och ägargränser. |
| Miljöernas identiteter | [environments.json](../tools/environments.json) | [check-environments.mjs](../tools/check-environments.mjs): läsande jämförelse av branch, Vercel, Render, Neon och Blob per miljö mot plattformarna; dess rapport läses av kretsloppet och Atlas ([Miljökontroll](operations/CLOUD-DELIVERY.md#miljökontroll)). Uppdateras i samma PR som en identitet ändras. |
| Avgränsad lokal retention | [retention-policy.json](../tools/retention-policy.json) | Uttryckligen valda `history`/`observations` (`--data-dir`, verkställs med `--apply`). Lokala agentmappar och när de tas bort står i [START-HERE](../START-HERE.md#lokala-mappar); policyn raderar inte `.cache`, handoffs, worktrees eller produktens papperskorgar. |
| Kretsloppets kontroller | [kretslopp-policy.json](../tools/kretslopp-policy.json) | [check-all.mjs](../tools/check-all.mjs) kör varje listad kontroll och skriver rapporten; Atlas läser samma lista. Ett verktyg märkt `optional` hoppas över när filen saknas. |
| Avsiktliga datalås i prov | [test-locks-exceptions.json](../tools/test-locks-exceptions.json) | [check-test-locks.mjs](../tools/check-test-locks.mjs): exakt provfil, kategorier och motivering. Posten tas bort när fyndet försvinner; en post utan fynd blir varningen `registry` i rapporten. |

### Fynd

[docs/findings](findings/README.md) samlar daterade rapporter från granskningar och prov (jämförelser, utredningar av rester, kontrollerade prov) som underlag för senare beslut. De är ögonblicksbilder, inte sakguider.

## Kretslopp

`python tools/atlas.py --check` är det enda kommandot: det kör `node tools/check-all.mjs`, som kör de läsande kontrollerna i [kretslopp-policy.json](../tools/kretslopp-policy.json) och skriver `.cache/check-all/report.md`, `report.json` och `summary.txt` (regenererbar utdata), och bygger sedan Atlas med utfallet, brancherna och miljöerna inbakade ([Atlas-guiden](../tools/system-map/README.md#kretslopp)). Varningar ger exit 0; bara en kontroll som inte kunde köras ger exit 1. En ny läsande kontroll registreras med en rad i policyn (id, label, category, tool, args, format) utan kodändring; `optional: true` betyder att den hoppas över tills verktyget finns, som miljöarkitektens `tools/check-environments.mjs` och UI/UX-agentens planerade `tools/check-ui-rules.mjs` (varnar per vy mot designreglerna); `local: true` betyder att den bara körs utanför CI, eftersom den behöver nycklar som aldrig läggs som repository secrets i det publika repot (workflowen läser bara `github.token`). Gamla ord kontrolleras av `tools/check-terminology.mjs` mot ordlistans kolumn *Gamla ord som inte längre används*; ord med förbehåll, som "bord (för bilden)", kontrolleras bara med `--include-ambiguous`, och namnen i ordlistans tabell över drift- och infrastrukturnamn rapporteras aldrig. Workflowen [kretslopp.yml](../.github/workflows/kretslopp.yml) kör samma sak vid PR, push till `main` och nattligen, laddar upp rapport och karta som artifact, skriver sammanfattningen som en kommentar i PR:en (uppdateras på plats) och nattligen in i det öppna ärendet med titeln **Kretsloppsrapport** och etiketten `kretslopp` om det finns. Jobbet skapar varken etikett eller ärende; Jakob gör det en gång: `gh label create kretslopp --description "Nattlig kretsloppsrapport" --color 0E8A16` och `gh issue create --title Kretsloppsrapport --label kretslopp --body "Uppdateras av workflowen Kretslopp."`. Regeln bakom står i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).

Verktygsingångarna [CLAUDE](../CLAUDE.md), [GEMINI](../GEMINI.md), [Copilot](../.github/copilot-instructions.md), [Windsurf](../.windsurf/rules/scoutgaming.md) och [Cursor](../.cursor/rules/scoutgaming.mdc) pekar på START-HERE och AGENTS. Ändra arbetsreglerna i AGENTS.
