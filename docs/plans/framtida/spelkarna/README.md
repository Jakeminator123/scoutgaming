# Spelkärna och kommersiell spelväg

Status: **föreslagen/uppskjuten**, 3 november 2026. Detta är återstående
bedömningsfrågor, inte en certifieringsrapport eller beställd implementation.
Återupptagning följer [planindexets livscykel](../README.md#livscykel).

Möjliga certifieringsgap prövas mot vald marknad, spelväg, avtal och labbomfattning.
Ett fastställt gap måste stängas före berörd acceptans. Tjänsteuppdelning är
en valfri förbättring; en flytt i sig visar inte att något krav är uppfyllt.

| # | Fråga och klassning | Återuppta när | Arbete och verifiering |
| --- | --- | --- | --- |
| 1 | Granskningsomfattning — förutsättning | Jakob väljer kommersiell spelväg och berörda parter. | Fastställ marknad, operatör/aggregator, ackrediterat labb och systemgräns. Verifiera en gemensamt fastställd kravlista med ansvar, bevis och acceptanskriterier; ingen extern kontakt beställs här. |
| 2 | Öresprecision — möjligt certifieringsgap | Spelväg, valuta och avrundningsmodell har beslutats. | Återverifiera insats, natural, split, försäkring och återbetalning med syntetiska öresbelopp. Jämför beslutad matematik, saldo och ledger genom hela konsumentvägen. Dokumentera i [blackjackguiden](../../../games/blackjack/README.md); ändra inte utbetalningspolicy som bieffekt. |
| 3 | Bolags-/rumsbindning — möjligt certifieringsgap | Befintligt bindningsuppdrag återupptas med erforderlig readiness. | Följ [körplanen](../../organisation/KORPLAN-v2.md#bolagsbindning-kvarvarande-leverans) och [API-kontraktet](../../../games/partner-api.md#company-binding). Verifiera skapande, start, kommandon och återanslutning samt negativa prov för fel bolag/rum; skapa ingen parallell migreringsplan. |
| 4 | Avbrott och ofullbordad runda — möjligt certifieringsgap | Säker paus och avräkning/återbetalning är definierade för vald spelväg. | Injicera AI-, medie-, transport- och processfel isolerat. Verifiera återanslutning, återspelning och exakt en avräkning mot riktig PostgreSQL. Utgå från [spelguiden](../../../games/blackjack/README.md#verifiering-och-gränser) och [återställningsguiden](../../../operations/ENVIRONMENT-RESTORATION.md). |
| 5 | Extern wallet — integrationsgap för sådan spelväg | Aggregatorns walletkontrakt och separat uppdrag är fastställda. | Specificera debit/credit, reservation, idempotens och recovery; prova dubletter, timeout efter commit och avstämning med syntetiska konton. [Partnerguiden](../../../games/partner-api.md#3-wallet-availability) beskriver nu intern demo och avstängd extern wallet; den ger ingen real-money-acceptans. |
| 6 | Isolera AI/chatt/tal — valfri förbättring | Ett belagt drift-, resurs- eller behörighetsproblem motiverar uppdelning. | Följ [ansvarsgränsen](../../../../services/game/README.md#vad-som-får-ändras). Bevara kärna, koordinator och atomiska pengar tillsammans; ge sidotjänster endast tillåtna committade fakta. Verifiera separata resurser och DB-roller samt att fel inte ändrar utfall eller bokföring. |
| 7 | Mediebindning — uppföljning av pågående beroende | TVÅ/VIDEO4:s arbete med V3-kompatibilitet och separata oföränderliga materialversioner kan granskas. | Samordna med TVÅ/VIDEO4, Atlas och OpenClaw; följ [mediaroller/versioner](../../../media/PRESENTATION-RUNTIME.md#mediaroller-och-versioner) och [publicerade versioner](../../../media/PRESENTATION-RUNTIME.md#publicerad-version-och-presentationskuvert). Verifiera klipp-ID, bytes/hash, beskrivningsrevision, publicerad profil och tidsbudget mot spelbord/version/runda, även vid felaktig bindning. Starta ingen konkurrerande implementation eller pausad talkörning. |
| 8 | Versionsbundet labbunderlag — möjligt certifieringsgap | Omfattningen i punkt 1 är fastställd och relevanta gap har hanterats. | Samla regler/matematik/RNG, behörighet, audit, sko-/rundåterspelning, belastning och återställning för fryst SHA och miljö. Spåra varje krav till bevis och kvarstående lucka. Håll lokala prov, CI, runtime och labbets beslut åtskilda; [testguiden](../../../../test/README.md) är ingång till prov. |

Punkt 7 följer ett redan pågående uppdrag; endast den senare granskningen ligger
här. Avbrottstålighet och mediebindning kan ingå i labbets krav även när en
tjänsteflytt är valfri. Befintliga sakguider bär kontrakten; den här listan
tas bort när dess kvarvarande syfte är uppfyllt.
