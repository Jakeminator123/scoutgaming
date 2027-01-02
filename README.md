# Scoutgaming

Scoutgaming är en blackjackplattform där spelaren möter en dealer i webbläsaren. Spelbolag publicerar egna spel, chefen ser ekonomin och utvecklaren bygger dealrar och scener i en studio. Repot byggs om från en ren stomme, så i dag finns bara en enkel sida, en hälsofråga och kontrollerna.

Reglerna står i [AGENTS.md](AGENTS.md). Hur produkten hänger ihop står i [kartan](KARTA.md). Hur långt bygget har kommit står i [protokollet](nystart/PROTOKOLL.md).

## Starta

Du behöver Node och npm i de versioner som står under `engines` i [package.json](package.json). Kör allt från roten.

```sh
npm ci
git config core.hooksPath .githooks
npm run kontroll
npm run dev -w @scout/ytor-webb
```

Den andra raden slår på den snabba kontrollen före varje commit och behövs en gång per klon. Den sista startar sidan på den lokala adress som skrivs ut.

| Kommando | Gör |
|---|---|
| `npm run typer` | Typkontroll av all kod |
| `npm run lint` | Oxlint |
| `npm run granser` | Prövar importerna mot `granser.json` |
| `npm run form` | Prövar att mappar och rutter har rätt form |
| `npm run prov` | Kör alla prov; `npm run prov -- verktyg` kör bara en mapp |
| `npm run kontroll` | De fem ovan i tur och ordning, stannar vid första fel |
| `npm run bygg` | Bygger webben och buntar realtidskanalen, som CI gör |

## Agentens koppling till Fly

`.mcp.json` ger en agent i repot Flys MCP-server med bara läsrätt, för arbetet med `tjanster/sprites`. Filen bär ingen inloggning: var och en loggar in själv en gång, med `/mcp` i sin agent. Det servern visar, som maskiner, namn och id:n, skrivs aldrig i Git.

## Trädet nu

```text
ytor/webb/                En enkel sida
tjanster/realtidskanal/   Svarar på en hälsofråga
verktyg/                  Kontrollerna som CI och hooken kör
granser.json              Vem som får läsa vem
.github/workflows/        CI och Foreign branch guard
.githooks/                Kontrollen före commit
nystart/                  Planen för ombygget; raderas i etapp 8
```

## Trädet som det ska bli

En mapp skapas först när dess första riktiga fil finns. Hela trädet står i [målbilden](nystart/MALBILD.md), avsnitt 2.

```text
ytor/        Det man ser: webb (spelare, spelbolag, chef) och studio (utvecklare)
tjanster/    Det som kör utan sida: spelserver, realtidskanal, dealerworker, sprites
spel/        En mapp per speltyp, först blackjack
innehall/    Personer, dockor, rigg, rörelser, rörelsescheman, bord, bakgrunder och scener
visning/     3D-scenen och utseendet, som studion och spelet delar
grund/       Konton, bolag, plånbok, spelbord, publicering, jobb, slump, filer, ingress och databas
prov/        Prov som rör flera mappar
verktyg/     Det som CI eller en utrullning startar
```
