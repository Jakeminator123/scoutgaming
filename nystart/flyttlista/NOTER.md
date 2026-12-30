# Flyttlistans noter

Skrivna av agenterna som gjorde [flyttlistan](LISTA.md), en del per uppdrag. De läses av den som tar in uppdragets filer i etapp 4 till 6. Ingen not ändrar en dom eller en plats; det gör bara ledaren, och besluten står i [protokollet](../PROTOKOLL.md).

## admin-app

### Utan självklar plats

- apps/admin/package.json och apps/admin/next.config.mjs: satta till etapp 3 steg 0, eftersom stommens tomma sida i ytor/webb behöver båda för next build. Målbilden säger samtidigt att inget flyttas i etapp 3, så de är facit för stommens nya filer. package.json har även roten som plats, för Node-versionen och overrides. apps/web/package.json och apps/web/next.config.mjs (uppdraget spelklient-webb) bör få samma steg.
- apps/admin/app/partner/login/page.tsx och apps/admin/app/partner/set-password/page.tsx: platsen är den gemensamma inloggningen ytor/webb/app/logga-in, men steget är 5.3. Skälet är att partner-login.tsx ligger i components/partner, som målbilden lägger i steg 3. Vill ledaren ha bolagets inloggning klar redan i 5.2 måste partner-login.tsx och partner-login-return.mjs flyttas dit samtidigt.
- apps/admin/app/api/health/route.ts: satt till 5.2 tillsammans med error.tsx, som läser svaret. Stommen kräver bara en hälsofråga i realtidskanalen (målbilden avsnitt 9), men webbens hälsoadress kan lika gärna komma i etapp 3.
- apps/admin/client/lobby/lib/utils.ts (cn): lagd i visning/utseende i 5.1, så att både webb och studio når den. Den behövs inte om casinos utseende redan har samma hjälpare; det är inte kontrollerat.
- apps/admin/client/lobby/components/ui/dropdown-menu.tsx: lagd hos lobbyn, eftersom bara lobbyns huvud använder den. Ska studion eller chefens yta ha samma meny hör den till visning/utseende.
- apps/admin/client/lobby/lib/catalog.mjs och apps/admin/client/runtime/public-lobby-catalog.mjs: lagda i ytor/webb, eftersom de sköter valet i adressen och det webbläsaren visar. Regeln att bara aktiva bolags öppna spel visas bor i grund/publicering och får inte bara finnas här.
- apps/admin/app/admin/system/page.tsx: mappen heter chef/spelintegritet i listan. Målbilden nämner ingen sådan chefssida, bara skobeviset i etapp 4 steg 6.

### Krockar

- apps/admin/proxy.ts (5.2) läser apps/admin/lib/admin-page-security.mjs (uppdraget admin-lib-rot). Läggs den filen i 5.3 med chefens yta bryts ordningen. Den bör ligga i 5.2, eller så läggs CSP för chefens sidor till i proxyn först i 5.3.
- apps/admin/proxy.ts och apps/web/proxy.ts (uppdraget spelklient-webb) blir samma fil, ytor/webb/proxy.ts. Båda bör ha steg 5.2.
- apps/admin/client/lobby/lib/catalog.mjs, catalog.d.mts, catalog.test.mjs och public-lobby-catalog.mjs (5.2) läser packages/presentation/contracts/operator-rooms-contract.mjs. catalog.mjs läser också packages/navigation/game-entry.mjs, och public-lobby-catalog.mjs läser packages/player-catalog/index.mjs. De tre lästa filerna ligger i andra uppdrag och måste komma senast i 5.2.
- apps/admin/app/admin/login/page.tsx och apps/admin/app/admin/set-password/page.tsx (5.2) läser components/studio-login.tsx, lib/studio-login-client.mjs och lib/next-page-navigation.mjs. De måste ligga i 5.2 eller tidigare, inte i 5.3 med övriga Admin-komponenter.
- Slutdomen för operators-section.tsx säger att bolagslistan inte ska visa spel som spelaren nekas, för att en spelare hör till ett bolag. Målbilden avsnitt 5 och 14 går före: Scouts lobby visar alla aktiva bolags spel, och bolagets egen adress visar bara det bolagets spel.
- Slutdomen för package.json anger Node 24.22.2. Målbilden avsnitt 9 låser 24.22.3, och den gäller i noten.
- apps/admin/app/admin/system/page.tsx läser i dag skobeviset genom Admins egen rutt. I det nya trädet får webben inte läsa skon, så sidan måste fråga spelservern (etapp 4 steg 6).

## admin-komponenter-ovrigt

### Utan självklar plats

- ytor/webb/delar (18 filer som huvudplats, bland dem alla i apps/admin/components/portal/): målbildens träd har ingen mapp för komponenter som bolagets och chefens sidor delar. Namnet delar är mitt val. De andra flyttlistorna för webben måste använda samma mapp.
- apps/admin/components/portal/ui.tsx och form.tsx (med form.css och portal.css): lagda i ytor/webb/delar enligt regel 6. Målbilden säger att visning/utseende äger knapparna och att både studion och spelet använder den. Ska studion ha samma dialoger och knappar bör filerna ligga i visning/utseende, med etapp 5 steg 1.
- apps/admin/components/admin/lib/economy-journal.mjs med typer och prov: målbildens avsnitt 12 nämner filen som facit för chefens yta (etapp 5 steg 3), men regel 6 säger att pengar hör till grund. Därför delad: läsning och summering till grund/planbok, namn och beloppsformat till ytor/webb/app/chef. De två IN-filer som läser den i dag (admin-accounts.mjs:1 och admin-system.mjs:1) använder bara format och namn. Summeringen läses bara av provet.
- apps/admin/components/partner/views/report-figures.mjs: räknar pengar men ligger i ytor/webb/delar, eftersom byte av period och valuta sker i webbläsaren och regel 7 förbjuder plånbokens kod där. Alternativet är att servern räknar allt i grund/planbok.
- apps/admin/components/partner/views/overview-visuals.tsx och .css: i dag läses de bara av bolagets översikt. Lagda i ytor/webb/delar eftersom slutdomen gör översikten till förlaga även för chefens.
- apps/admin/components/table-card.tsx med stil och flöde: delas i dag av chef och bolag. Lagd bara i ytor/webb/app/spelbolag, eftersom U6 säger att chefen får öppna, pausa och ta bort men inte ändra valen.
- apps/admin/components/partner/partner-login.tsx och studio-login.tsx: båda går till ytor/webb/app/logga-in. Ledaren bör avgöra om de blir ett formulär eller två. Dagens uppdelning ser till att bolagets formulär aldrig ger Scouts personal en session.
- apps/admin/components/portal/command-palette.tsx, command-palette.css och palette-items.mjs: sökpaletten nämns inte i målbilden och är enligt slutdomen det första att stryka. Då måste .sg-toaster (command-palette.css:67-74) räddas till portal-toaster.tsx.

### Krockar

- apps/admin/components/partner/partner-session-actions.tsx ska till ytor/webb/delar, eftersom apps/admin/components/admin/admin-shell.tsx:8 också läser den, men den läser partner-copy.mjs som hör till bolagets sidor. Löst genom att orden för utloggning och skal delas ut till delar.
- apps/admin/components/portal/palette-items.mjs läser apps/admin/components/admin/admin-menu.mjs, alltså chefens del från en delad mapp. Adresserna måste skickas in som argument.
- apps/admin/components/admin/table-card-controls.tsx (uppdraget admin-komponenter-rot) läser table-card.tsx, som nu hamnar i app/spelbolag. Chefens fil får inte läsa den och behöver egna knappar.
- apps/admin/components/partner/partner-copy.mjs körs i webbläsaren och läser packages/studio-access/server/partner-access-policy.mjs, som går till grund/bolag. Läsriktningen håller, men grund/bolag behöver en ren dörr för behörighetskartan utan databas.
- apps/admin/components/partner/views/overview.jsx och rooms.jsx beror på varandra genom SceneThumb, och reports.jsx läser CurrencySwitch ur overview.jsx. Kedjan bryts när SceneThumb klipps och CurrencySwitch går till delar.
- Ordningen beror på andra listor: apps/admin/components/studio-login.test.mjs (etapp 5 steg 2) läser apps/admin/app/admin/login/page.tsx och set-password/page.tsx (uppdraget admin-app). studio-login.tsx läser apps/admin/lib/studio-login-client.mjs, och partner-login.tsx läser apps/admin/lib/partner-login-return.mjs (båda i admin-lib-rot). De fyra måste ha etapp 5 steg 2 eller tidigare.
- Filerna i etapp 5 steg 3 läser apps/admin/lib/partner-data.mjs, partner-session.mjs, partner-session-actions.mjs, partner-words.mjs och next-page-navigation.mjs, apps/admin/lib/rooms/partner-room-selection.mjs och packages/navigation/workspace-surfaces.mjs. De ligger i andra listor och får inte hamna efter etapp 5 steg 3.

## admin-komponenter-rot

### Utan självklar plats

- Alla 26: målbilden säger bara ytor/webb/app/chef. Undermapparna konton, bolag och drift är mitt val efter dagens sidor accounts, companies och system. Ledaren bör ge samma namn till sidorna i uppdraget admin-app.
- apps/admin/components/admin/leave-guard.tsx och apps/admin/components/admin/use-leave-guard.ts: de blir en vakt. Den ligger i ytor/webb/app/chef, eftersom bara chefens formulär läser den i dag. Den läser apps/admin/components/partner/partner-navigation-guard.mjs, som hör till bolagets yta. Målbilden har ingen mapp för det som bolagets och chefens sidor delar.
- apps/admin/components/admin/admin-tabs.tsx: allmän byggsten som bara kontosidorna läser. Den ligger i ytor/webb/app/chef men kunde ligga i visning/utseende.
- apps/admin/components/admin/admin-shell.tsx: skalet ligger i ytor/webb/app/chef, men läser det delade skalet i apps/admin/components/portal/, som bolagets yta också använder. Den delade platsen avgörs i uppdraget admin-komponenter-ovrigt.
- apps/admin/components/admin/admin-system.mjs: målbildens avsnitt 5 nämner ingen driftsida för chefen. Avsnitt 12, etapp 4 steg 6, har däremot skobeviset för chef och bolag. Därför ligger filen i ytor/webb/app/chef/drift.
- apps/admin/components/admin/account-actions.mjs och account-tools.tsx: målbildens avsnitt 5 nämner inte att chefen sköter spelarkonton och personalkonton. Filerna har domen IN och ligger därför i ytor/webb/app/chef/konton. Reglerna för lösenord och namn ägs av grund/konton, och sidan visar dem bara.

### Krockar

- Läsriktningen håller för alla 26, eftersom allt ligger i ytor/webb. Alla har etapp 5, steg 3. Det förutsätter att de IN-filer de läser i apps/admin/components/portal/, apps/admin/components/partner/, apps/admin/components/admin/lib/, apps/admin/components/admin/tools/, apps/admin/components/partner-journal-loader.mjs, apps/admin/components/table-card.tsx, apps/admin/lib/admin-pages.ts och apps/admin/lib/partner-words.mjs får etapp 5, steg 3 eller tidigare i sina uppdrag. Det har jag inte kunnat kontrollera, eftersom de listorna inte fanns när jag läste mappen.
- apps/admin/components/admin/company-create-flow.mjs läser packages/navigation/operator-slug.mjs, som går till grund/bolag i etapp 4, steg 4. Koden körs i webbläsaren, och regel 7 förbjuder lagring och databas där. grund/bolag behöver därför en ren dörr utan databas för adressregeln.
- Listan över upptagna adressnamn i packages/navigation/operator-slug.mjs saknar de nya sidorna chef, spelbolag och logga-in. Ett bolag kan annars ta ett sådant namn. Det gäller uppdraget som flyttar den filen.
- apps/admin/components/admin/company-settings-flow.mjs läser bolagets journal genom apps/admin/components/partner-journal-loader.mjs, och company-team-flow.mjs läser apps/admin/lib/partner-words.mjs. Läggs de två under ytor/webb/app/spelbolag läser chefens sidor bolagets mapp. Det bryter ingen regel, men en delad plats är tydligare.
- Målbilden säger att ett Scout-konto har två vyer utan spärr mellan chef och utvecklare (avsnitt 14). nystart/malbild/datamodell.md rad 36 har skilda roller admin, chief och developer, och motläsaren kräver rollval i inbjudan. Inbjudan i account-tools.tsx kan inte bli klar förrän det är avgjort.
- Målbildens avsnitt 7 säger att databasfunktionen spärrar en spelare. datamodell.md rad 221 säger blockera eller stänga. Ingen av dem nämner att öppna ett spärrat konto igen, som account-actions.mjs har som åtgärd i dag.

## admin-lib-rot

### Utan självklar plats

- apps/admin/lib/studio-error-log.mjs: en loggfunktion utan tabell har ingen given mapp i grund. Lagd i grund/konton steg 4, bredvid skyddad(), som alla rutter går genom. Alternativet är grund/databas, som alla i grund får läsa.
- apps/admin/lib/studio-admin-api.mjs (och .d.mts): ruttabellen försvinner. Kraven (minsta roll, omläst session, mejl efter commit, inget inre fel i svaret) lades på skyddad() i grund/konton steg 4. Alternativet är ytor/webb/app/chef i etapp 5.
- apps/admin/lib/studio-admin-contract.mjs (och .d.mts): listan över vägar ersätts av rutterna. Kravet på en exakt lista av sökfrågor lades i grund/konton steg 4, eftersom studio-native-request.mjs läser den där.
- apps/admin/lib/studio-admin-data.mjs (och .d.mts): filen delas. Spelarlista och pengarörelser går till grund/planbok, rollbyte och borttagning av konton till grund/konton. Hela filen står på steg 4 och inte 3, eftersom den läser studio-access-policy.mjs och studio-admin-contract.mjs.
- apps/admin/lib/design-preview-catalog.mjs: chefens lista över bolag och spel. Lagd i grund/publicering steg 5, eftersom prövningen av om ett spel går att spela ska vara samma som vid spelstart. Sidan kommer i etapp 5, steg 3.
- apps/admin/lib/deletion-contract.mjs: enda läsaren är permanent-deletion-api.mjs, som delas mellan bolag och publicering. Lagd i grund/bolag steg 4, eftersom publicering får läsa bolag men inte tvärtom.
- apps/admin/lib/permanent-deletion-api.mjs: borttagning av spel hör till grund/publicering och borttagning av bolag till grund/bolag. Hela filen står på steg 5, med grund/bolag som andra plats.
- apps/admin/lib/partner-session.mjs: målbilden nämner både grund/konton och grund/bolag. Konton står som huvudplats, eftersom sessionen är kärnan i filen.
- apps/admin/lib/partner-table-api.mjs: målbilden nämner filen både i etapp 4, steg 5 (grund/publicering) och som facit för bolagets yta i etapp 5, steg 3. Den står på etapp 4, steg 5 med ytan som andra plats.
- apps/admin/lib/partner-words.mjs: orden läses av både chefens och bolagets sidor. Lagd direkt i ytor/webb och inte i grund/bolag, eftersom det är text på skärmen.
- apps/admin/lib/admin-page-security.mjs: gäller bara chefens sidor (etapp 5, steg 3), men apps/admin/proxy.ts läser den. Lagd i steg 2, så att den finns när proxyn kommer.
- apps/admin/lib/ui-server.ts: sessionsvakten för chefens sidor. Lagd i ytor/webb, etapp 5, steg 3, eftersom admin-pages.ts är enda läsaren. Studion behöver samma vakt i etapp 6 men får inte läsa ytor/webb, så den gemensamma prövningen bör ligga i skyddad().

### Krockar

- apps/admin/lib/studio-native-request.mjs (grund/konton, etapp 4 steg 4) läser sidlistan i design-preview-paths.mjs (ytor/webb, etapp 5 steg 2). Sidlistan måste skickas in som argument.
- apps/admin/lib/studio-native-auth-actions.mjs (grund/konton) läser studioLoginReturnTo ur studio-login-client.mjs (ytor/webb), rad 8 och 154. Importen stryks och ytan prövar returadressen.
- apps/admin/lib/partner-session.mjs (steg 4) läser partner-data.mjs (etapp 5), partner-table-api.mjs och partner-assignment.mjs (steg 5) genom sen import på rad 557, 618, 780 och 795, och de två första läser tillbaka. Ruttdelen från rad 773 blir rutter i ytor/webb, så bryts cirkeln.
- apps/admin/lib/studio-admin-api.mjs (steg 4) läser felsvar ur partner-assignment.mjs, rooms/presentation-room-api.mjs och rooms/room-game-config-api.mjs, som hör till publiceringen. Felkoderna får följa med varje åtgärd.
- apps/admin/lib/studio-native-runtime.mjs (steg 4) läser filer från steg 5 och 6: design-preview-catalog.mjs, permanent-deletion-api.mjs, resource-lifecycle-api.mjs och shared-table-proof-readout.mjs. Det löses av att filen upplöses.
- apps/admin/lib/partner-assignment.mjs (rad 14) och partner-table-api.mjs (rad 13) i grund/publicering läser packages/presentation/contracts/room-game-config.mjs, som blir spel/blackjack/kontrakt. Grund får inte läsa spel, så gränserna måste skickas in från ytan.
- apps/admin/lib/partner-game-readout.mjs (grund/planbok, steg 3) har readPublishedRoomSettings (rad 142-158), som läser publicerade inställningar, och partner-table-api.mjs rad 8 läser den. Planboken får inte läsa publiceringen, så funktionen stryks och spelversionen läses i grund/publicering.
- apps/admin/lib/shared-table-proof-readout.mjs står på steg 6 i målbildens tabell, men dess rutt ska ligga i tjanster/spelserver, som får sin start först i steg 7. Rutten får vänta till steg 7.
- apps/admin/lib/operator-accounts.mjs (grund/bolag) skriver i kontotabellerna (rad 139-148), som grund/konton äger. Skrivningen måste gå genom funktioner i grund/konton.
- apps/admin/lib/operator-admin-api.mjs (grund/bolag) läser workspaceSurfacePath ur packages/navigation/workspace-surfaces.mjs (rad 10). Blir den filen en del av ytor/webb måste adressen skickas in som argument.
- apps/admin/lib/admin-reads.ts har sättet flytta, men läser genom native.api.handle och apiBase (rad 12-13), som försvinner med ruttabellen. I praktiken är den bind_om.

## admin-prov

### Utan självklar plats

- apps/admin/test/admin/studio-admin-contract.test.mjs: lagd i grund/konton/prov (etapp 4 steg 4), eftersom apps/admin/lib/studio-native-request.mjs och apps/admin/lib/studio-admin-api.mjs läser listan. De verkliga adresserna finns först med rutterna i etapp 5, så ytor/webb är också möjligt. Provet ska ligga där uppdraget för apps/admin/lib lägger studio-admin-contract.mjs.
- apps/admin/test/navigation/workspace-surfaces.test.mjs: lagd i grund/bolag/prov (etapp 4 steg 4), eftersom målbilden säger att bara omdirigeringen mellan sidor i packages/navigation går till ytor/webb, och eftersom apps/admin/lib/operator-admin-api.mjs läser adresserna. Räknas bolagets sidadresser som sidkod blir det ytor/webb i etapp 5 steg 3.
- apps/admin/test/admin/studio-admin-data.test.mjs: rör både spelare och pengajournal (planbok) och roller (konton). Lagd i grund/planbok/prov, som får läsa grund/konton, med grund/konton/prov som extra plats. Steget är 4 och inte 3, eftersom rollerna kommer i steg 4.
- apps/admin/test/access/partner-set-password.test.mjs: skyddsnätets krav I5 hör till grund/konton, men provet på rad 163 aktiverar också medlemskap, som grund/bolag äger. Konton får inte läsa bolag, så provet ligger i grund/bolag/prov med grund/konton/prov som extra plats.
- apps/admin/test/access/partner-login.test.mjs: lagd i etapp 5 steg 2, eftersom målbilden har en gemensam inloggning. Räknas bolagets inloggning till bolagets yta blir det steg 3.
- apps/admin/test/access/partner-view-access.test.mjs: provar behörighet men går genom apps/admin/lib/partner-data.mjs, som hör till bolagets yta. Lagd i ytor/webb/prov (etapp 5 steg 3). Hamnar läsningen av bolagets data i grund bör provet följa med dit.
- apps/admin/test/navigation/next-page-navigation.test.mjs: sidskyddet i apps/admin/lib/ui-server.ts gäller både chefen och utvecklaren. Lagd i ytor/webb/prov (etapp 5 steg 2). Studion får inte läsa ytor/webb, så ledaren bör bestämma om skyddet ska ligga i grund/konton eller om studion får ett eget prov i etapp 6.
- apps/admin/test/storage/studio-native-runtime.test.mjs: startfilen upplöses enligt flyttabellen. Provet delas mellan grund/konton, grund/databas och ytor/webb, där miljo.ts bär inställningarna.
- apps/admin/test/access/studio-proxy-ingress.test.mjs: lagd i ytor/webb/prov (etapp 5 steg 2), eftersom provet laddar apps/admin/proxy.ts. Reglerna för rubrikerna ligger i grund/ingress från etapp 4 steg 7 och är oprovade här fram till etapp 5.
- apps/admin/test/navigation/operator-slug-reserved.test.mjs: listan ligger i grund/bolag (etapp 4 steg 4), men provet läser webbens verkliga rutter. Lagd i ytor/webb/prov i etapp 5 steg 2, när rutterna finns.
- apps/admin/test/rooms/room-limit-profiles.test.mjs: skyddsnätets R7 räknar provet till spelreglerna, men koden är text för bolagets spelkort. Lagd i ytor/webb/prov (etapp 5 steg 3). Behöver studions steg 5 samma nivåer måste de ligga i spel/blackjack/kontrakt.
- apps/admin/test/rooms/shared-table-proof-readout.test.mjs: målbilden delar koden på tre mappar. Lagd i spel/blackjack/prov (etapp 4 steg 6), med tjanster/spelserver/prov som extra plats för fallen om roll och bolag i steg 7.

### Krockar

- Fyra prov ligger tidigare än apps/admin/lib/partner-data.mjs, som hör till bolagets yta i etapp 5 steg 3: apps/admin/test/access/partner-session.test.mjs, apps/admin/test/access/partner-permission-matrix.test.mjs och apps/admin/test/operators/partner-admin-workspace.test.mjs (etapp 4 steg 4) samt apps/admin/test/access/partner-login.test.mjs (etapp 5 steg 2). Kraven på bolagsgräns ska finnas redan i etapp 4, så provens fall delas. Alla fyra bryter mot regel 5 om filen räknas som en helhet.
- apps/admin/test/access/partner-permission-matrix.test.mjs läser också packages/navigation/partner-navigation.mjs och apps/admin/components/partner/partner-copy.mjs, som hör till sidorna. Rad 200 och 214 väntar till etapp 5 steg 3.
- apps/admin/test/access/partner-set-password.test.mjs läser apps/admin/lib/studio-login-client.mjs, apps/admin/components/studio-login.tsx och apps/admin/app/partner/set-password/page.tsx, som kommer i etapp 5. Det gäller bara sidprovet på rad 272.
- apps/admin/test/access/partner-session.test.mjs (rad 639, 665, 696, 702), apps/admin/test/access/partner-permission-matrix.test.mjs (rad 280), apps/admin/test/operators/partner-admin-workspace.test.mjs (rad 310, 343), apps/admin/test/operators/operator-audit.test.mjs (rad 96, 99) och apps/admin/test/operators/partner-team-api.test.mjs (rad 420) har fall om publicering. De väntar till etapp 4 steg 5, fast resten av filen tas in i steg 4.
- apps/admin/test/access/studio-native-credentials.test.mjs ligger i grund/konton men läser apps/admin/lib/studio-admin-data.mjs, vars spelardel hör till grund/planbok. Konton får inte läsa planbok, så rollborttagningen på rad 147 måste läsa en del som ligger i grund/konton.
- Kodens läsriktning, inte provens: apps/admin/lib/studio-native-auth-actions.mjs (rad 8, grund/konton) läser apps/admin/lib/studio-login-client.mjs, som hör till ytor/webb. Returadressen måste skickas in som argument.
- Kodens läsriktning, inte provens: apps/admin/lib/studio-native-request.mjs (rad 3, grund/konton) läser packages/navigation/workspace-surfaces.mjs. Ligger den i grund/bolag eller ytor/webb bryts riktningen, så listan med sidor bör skickas in som argument.
- apps/admin/lib/studio-login-client.mjs (etapp 5 steg 2) läser apps/admin/lib/partner-login-return.mjs, som därför också måste tas in senast i steg 2, fast den gäller bolagets yta.
- apps/admin/test/access/studio-login-client.test.mjs, apps/admin/test/access/studio-native-mail.test.mjs och apps/admin/test/media/registry/private-media-check.test.mjs har sättet flytta, men adresser, rollnamn eller filtyp i dem måste ändras. I praktiken är de närmare bind_om.

## drift-rot

### Utan självklar plats

- ops/cloud/gateway.mjs: lagd i tjanster/spelserver, med grund/ingress som andra plats. Lyssnaren, hälsan, versionen och bordets socket hör till spelservern. Tvätten av förfalskade huvuden (proxyHeaders) hör till ingressen. Målbildens tabell nämner båda mapparna utan att säga vad som går vart.
- ops/cloud/test/vercel-ingress.test.mjs: delas. Signaturfallen går till grund/ingress/prov och fallen som startar createCloudGateway till tjanster/spelserver/prov. Ett alternativ är att lägga hela provet i prov/hand.
- .cursorignore: har domen IN men saknas i målbildens lista över stommens filer (avsnitt 9). Lagd i etapp 3, steg 0, så att skyddet av .env och nycklar finns från början.
- .dockerignore: lagd i roten i etapp 4, steg 7, tillsammans med containern. Den saknas också i målbildens listor.
- ops/cloud/child-diagnostics.mjs och ops/cloud/config.mjs: båda är byggda för en barnprocess som försvinner. Lagda i tjanster/spelserver utan eget filnamn, eftersom målbilden inte ger något.
- ops/neon-studio/025-studio-jobs.sql: tabellen går in med grundschemat i etapp 4, steg 1, enligt flyttabellen. Köns kod och prov kommer först i etapp 6, steg 3, så tabellen står oprövad till dess.

### Krockar

- Containern har två tider i målbilden. Avsnitt 9 säger att CI-jobbet spelserver bygger containern från etapp 4, steg 1, men flyttabellen lägger Dockerfile och start i steg 7. Listan följer tabellen. Jobbet kan alltså inte finnas före steg 7 utan en tillfällig container.
- ops/cloud/container-entry.mjs:12 kräver en databasadress som slutar på .neon.tech. CI ska starta containern mot en egen tom databas (nystart/malbild/ts-kedja-ci.md:152), och då nekas starten. Rad 11 kräver dessutom en Blob-nyckel, fast spelservern inte ska läsa innehall.
- coreSha saknar en plats som håller reglerna. ops/cloud/start.mjs och ops/cloud/test/version.test.mjs läser tools/core-boundary.mjs, men tjanster ska inte läsa verktyg. nystart/malbild/ts-kedja-ci.md vill flytta coreSha till spelpaketet, men funktionen läser filer från disk och får då inte ligga i karna eller kontrakt (regel 3). Förslag: tjanster/spelserver. Filen ligger i uppdraget smaomraden.
- ops/cloud/process-group.mjs har sättet flytta, men målbildens tabell behåller bara closeGateway. I praktiken är det bind_om. Filen läser också WEB_PORT ur ops/cloud/config.mjs, som skrivs om i samma steg.
- ops/cloud/vercel-ingress.mjs läser packages/navigation/operator-slug.mjs (grund/bolag) och packages/navigation/game-entry.mjs, men grund/ingress får inte läsa andra mappar i grund. Det löser sig bara om HTML-vägen för /blackjack klipps i samma PR.
- ops/neon-studio/migrations.mjs läser packages/operators/server/operator-audit-actions.mjs, som går till grund/bolag i steg 4. grund/databas i steg 1 får inte läsa den. Listan över tillåtna handlingar i journalen måste stå i schemat eller prövas i grund/bolag.
- test/access/player-registration.mjs (rad 9-10) och test/operators/table-address-api.mjs (rad 207) prövar ingressen, som kommer först i steg 7. Koden som de i övrigt prövar kommer i steg 4 och 5. Ingressfallen behöver brytas ut till steg 7. Filerna ligger i andra uppdrag.
- ops/cloud/config.mjs (inspectCloudBootstrap) kräver eller skapar ett första adminkonto vid start. Målbilden låter grund/databas/installera.ts skapa det första Scout-kontot en enda gång, så delen faller i spelservern.
- .gitguardian.yaml och .githooks/pre-commit står i målbildens lista över stommens filer men har domen RADERA. De måste skrivas nya i stommen eller strykas ur listan.

## paket-ovrigt

### Utan självklar plats

- packages/navigation/game-entry.mjs: lagd i grund/publicering (4:5) med ytor/webb som andra plats. table-address.mjs:2 läser spellistan GAMES och table-address-api.mjs:16 läser approvedGameQuery redan i steg 5. Spelbordets klient läser också filen, så den behöver en egen dörr som är ren kod utan databas.
- packages/studio-registry/server/storage-contract.mjs: nämns inte i flyttabellen. Lagd i grund/databas (4:1), eftersom säkra databasfel, kanonisk JSON, hash och revision behövs av nästan alla mappar i grund, och alla får läsa databas.
- packages/shared/image-signature.mjs: nämns inte i flyttabellen. Dagens enda läsare med domen IN är bolagets logga, som stryks. Lagd i grund/filer i 5:1, där startinläsningen av bakgrundsbilder kan bli den första nya läsaren. Alternativet är 6:1 eller 6:3, när studion tar emot uppladdningar.
- packages/studio-registry/server/runtime-object-lifecycle.mjs: nämns inte i flyttabellen. Lagd i grund/filer (äger assets) i 5:1, när de första raderna som pekar på filer skrivs. Själva raderingen kommer i 6:3.
- packages/shared/studio-error.mjs: nämns inte i flyttabellen. Lagd i grund/filer (4:5), eftersom bara blob-reader och private-media-contract läser den bland IN-filerna. Den kan slås ihop med felklassen i studio-scope.mjs.
- packages/navigation/workspace-surfaces.mjs: lagd i ytor/webb i 5:2 och inte 5:3, eftersom inloggningens returadress läser den (studio-login-client.mjs:1, partner-login-return.mjs:1).
- packages/storage/server/player-administration.mjs: tabellen säger grund/planbok och databasfunktionerna, men lösenordsbytet (rad 41-57) skriver kontots tabell, som grund/konton äger. Därför står grund/konton som extra plats.
- packages/studio-registry/server/studio-jobs-contract.mjs: lagd i grund/jobb i 6:3 tillsammans med kön. Den står bara som facit i etapp 6, utan egen rad i tabellen.
- packages/player-catalog/index.mjs: nämns inte i flyttabellen. Lagd i lobbyns mapp i ytor/webb (5:2). Om lobbysidan läser listan direkt på servern genom grund/publicering behövs den kanske inte alls.

### Krockar

- packages/studio-access/studio-scope.mjs står i tabellen i steg 4 (grund/konton), men postgres-store.mjs:4, repository.mjs:4 och storage-contract.mjs:1 läser den i steg 1, och grund/databas får inte läsa grund/konton. Felklassen måste finnas i grund/databas från steg 1; den platsen står i aven.
- packages/operators/server/operator-store.mjs har två rader i tabellen: grund/bolag i steg 4 och grund/publicering i steg 5. Den läser dessutom operator-portal-store.mjs (steg 5), och grund/bolag får inte läsa grund/publicering. Filen måste delas; listan säger 4:4 med publicering i aven.
- packages/storage/server/player-operator.mjs går till grund/planbok (steg 3), men services/game/storage/async-player-auth.mjs:6 läser den och går till grund/konton (steg 4). Konton får inte läsa planbok, så bolaget måste skickas in eller läsas på ett annat sätt.
- packages/storage/server/player-administration.mjs (steg 3) skapar konto och lösenord, men grund/konton kommer först i steg 4. Tabellerna finns i grundschemat från steg 1, så databasfunktionerna går att skriva, men lösenordsbytet får vänta till steg 4.
- packages/navigation/server/platform-routing.mjs går till grund/ingress, som inte får läsa andra mappar i grund. backendPlatformPath läser i dag spelbordets adressform ur table-address.mjs (rad 5), som ligger i grund/publicering. Läsningen faller: bordets adress når aldrig spelservern, och ingressen känner bara bordets id (målbilden avsnitt 7, och avgörande 8 i etapp-4/plan-7.md). Formen skickas alltså inte in. Importerna i ops/cloud/vercel-ingress.mjs:3-4, som läser game-entry och operator-slug, faller när HTML-vägen för /blackjack klipps.
- platform-routing.mjs (4:7) läser också player-lobby.mjs och workspace-surfaces.mjs, som kommer i 5:2. Det löser sig bara om platformRoute lämnas kvar till ytor/webb i etapp 5.
- packages/navigation/game-entry.mjs (4:5) läser player-lobby.mjs (5:2) i gameEntryRedirect (rad 99-103). Den delen måste vänta till ytor/webb.
- packages/operators/server/operator-portal-store.mjs:23 (4:5) läser image-signature.mjs (5:1). Importen försvinner, eftersom bolagets logga är struken.
- packages/navigation/workspace-surfaces.mjs läses av apps/admin/lib/studio-native-request.mjs:3 och operator-admin-api.mjs:10, som går till grund/konton och grund/bolag i steg 4. Grund får inte läsa ytor, så de importerna måste bort; operator-admin-api kan använda isOperatorSlug i stället.
- services/game/studio/studio-game-commands.mjs:4 (steg 3 i tabellen) läser studio-access-policy.mjs, som kommer i steg 4. Den skrivs om till databasfunktioner, så importen ska bort.
- Det globala låset i packages/storage/server/postgres-store.mjs:112 är samma lås som i repository.mjs:88. Slutdomen vill stryka det direkt, men målbilden behåller de globala låsen till steg 8 och nämner inte rad 112. Noten säger steg 8.
- packages/server-transport/paths.mjs har sättet bind_om i uppdraget och efter motläsningen, medan slutdomen säger flytta. Listan följer bind_om.

## prov-media

### Utan självklar plats

- test/storage/db-snapshot.mjs: lagd i grund/databas/prov, etapp 7 steg 0, tillsammans med tools/db-snapshot.mjs (uppdraget smaomraden). Verktyget bär SQL, och regel 4 i målbilden tillåter SQL bara i grund/, innehall/*/lagring.ts och prov/, så verktyg/ passar inte. Hamnar verktyget på annan plats eller i annat steg ska provet följa med.
- test/fixtures/engine-qa.mjs: delas. Databasen per prov behövs i etapp 4 steg 1 (prov/databas), men starten av spelservern kan inte köras före steg 7 (tjanster/spelserver/prov).
- test/storage/database-roles.mjs: lagd i steg 1, eftersom målbilden vill se rollprovet tidigt. Handen genom koordinatorn (rad 445) kan inte köras före steg 6 och går till spel/blackjack/prov.
- test/fixtures/room-game-config-sql-checks.mjs: skrivs i två steg. Samtidig publicering hör till grund/publicering (steg 5), rundans låsta version och skobeviset till spel/blackjack/prov (steg 6).
- test/storage/postgres-persistence.mjs: delas. Transaktionerna går till grund/databas/prov i steg 1, regeln om hela ören (rad 171) och kravet på en stängd spelare (rad 318) till grund/planbok/prov i steg 3.
- test/fixtures/blackjack/deterministic-random.mjs: delas. Slumpströmmen går till prov/fixtur, men capacityShoeFixture (rad 41) läser Round och går till spel/blackjack/prov.
- test/fixtures/blackjack/table-memory-store.mjs: lagd i prov/fixtur eftersom prov i både spel och tjanster läser den. Den kunde också ligga i grund/spelbord/prov, som äger portarna.
- test/fixtures/blackjack/behavior.mjs, regression.json och reserve-policy.json: lagda i spel/blackjack/prov och inte i prov/fixtur, eftersom bara provet av spelkärnan läser dem.
- test/fixtures/postgres-shared-table-process.mjs: lagd i spel/blackjack/prov eftersom den kör koordinatorn och startas av test/blackjack/postgres-shared-table.mjs. skyddsnat.md rad 190 räknar den till den neutrala fixturen.
- test/presentation/runtime/postgres-presentation-receiver.mjs: mottagaren bor i grund/spelbord, men provet läser också koden i spel/blackjack/spelbord och ligger därför i spel/blackjack/prov.

### Krockar

- test/fixtures/engine-qa.mjs (steg 1) läser services/game/server.mjs (steg 7) och packages/operators/server/operator-store.mjs (steg 4 och 5). Löst med delning; Studio-delen på rad 113-167 klipps.
- test/storage/database-roles.mjs (steg 1) läser koordinatorn och bordets lagring (steg 6), operator-store (steg 4 och 5), och player-administration (steg 3), bo-auth-epoch och craig-identity (steg 4). De fallen måste vänta till sina steg. grund/ får inte heller läsa spel/, så handen på rad 445 kan inte ligga i grund/databas/prov.
- test/storage/postgres-persistence.mjs (steg 1) läser player-administration (steg 3) och async-player-auth, craig-identity och bo-auth-epoch (steg 4). Fallen på rad 30 och 39 behöver dem inte.
- test/fixtures/room-game-config-sql-checks.mjs (steg 5) läser koordinatorn, bordets lagring och skobevisets läsning (steg 6). Den delen skrivs i steg 6.
- test/speech/generated/platform-native-websocket.mjs (etapp 4 steg 7) läser services/game/public/shared-room-client.mjs, som kommer i etapp 5 steg 2. Fallet på rad 289 får vänta.
- test/fixtures/shared-wallet-sql-checks.mjs (steg 3) läser LockSetExceeded ur bordets ports.mjs, som går till grund/spelbord i steg 6. grund/planbok får inte läsa grund/spelbord, så plånbokens prov behöver ett eget fel. Målbilden flyttar bara WalletDenied och ledgerKey.
- test/fixtures/blackjack/table-memory-store.mjs kommer i steg 6 men läses av test/games/rng-integration.mjs rad 149 och test/access/player-results.mjs rad 11 (bara DEFAULT_CONFIG). Tas de proven in i steg 2 eller 3 måste de fallen vänta eller få egna provtal. Det avgörs i uppdraget prov-ovrigt.
- pglite-roles.mjs, postgres-shared-table-process.mjs och pool-pressure.mjs har sättet flytta men hämtar pg genom services/game/package.json. Den adressen måste ändras vid flytten.

## prov-ovrigt

### Utan självklar plats

- test/games/core-boundary.mjs: lagd i verktyg/granser.test.ts i etapp 3, steg 0, eftersom målbildens avsnitt 9 bygger granser.ts på tools/core-boundary.mjs och kräver ett prov per förbud i stommen. De två första fallen läser den riktiga kärnan och kan inte köras före etapp 4, steg 2. Målbilden säger också att inget flyttas i etapp 3, så alternativet är att skriva stommens prov nytt och ta in filen i etapp 4, steg 2.
- test/access/cloud-admin-bootstrap.mjs: lagd i grund/databas/prov, etapp 4, steg 1, eftersom installera.ts skapar det första Scout-kontot. Dagens prov startar motorn och loggar in, och inloggningen finns först i steg 4.
- test/blackjack/shared-table-runtime.mjs: koden den provar hamnar i grund/spelbord, men provet använder blackjacks koordinator, som grund inte får läsa. Lagd i spel/blackjack/prov. Då får grund/spelbord inget eget prov av körningen.
- test/access/player-password.mjs: läser både kontots lösenord och player-administration.mjs, som går till grund/planbok. Lagd i grund/konton/prov, steg 4. Att saldot är orört läses med SQL i provet.
- test/games/rng/game-rng.mjs och test/games/rng/rng-sample.mjs: lagda i grund/slump/prov, eftersom verktyg/ bara får ha det som CI eller en utrullning startar. Då bör tools/rng-sample.mjs, som ligger i ett annat uppdrag, också till grund/slump i etapp 4, steg 2.
- test/delivery/render-deploy.mjs: lagd i verktyg/utrullning.test.ts i etapp 4, steg 7, eftersom den nya spelservern ska rullas ut då. Slutdomen byter tjänsterna först i etapp 7. tools/render-deploy.mjs måste få samma steg.
- test/access/vercel-frontend-origin.mjs och test/access/game-entry-auth-http.mjs: prövar i dag inloggning och spel i samma motor. I det nya loggar webben in spelaren. Lagda i tjanster/spelserver/prov, och kravet på kakan i den första följer med till grund/konton/prov.
- test/rooms/platform-room-routing.mjs och test/rooms/shared-room-command-client.mjs: båda går genom flera mappar som inte får läsa varandra, så de ligger i prov/hand. Den första går genom realtidskanalen, ingressen och spelservern, och den andra genom klienten och spelserverns kommandoväg.

### Krockar

- test/blackjack/blackjack-table.mjs (rad 19) och test/blackjack/blackjack-presentation.mjs (rad 12) ligger i etapp 4, steg 6, eftersom målbilden vill ha fallen vända i samma PR som koordinatorn. De läser packages/presentation/contracts/shared-room-replay.mjs, som flyttabellen lägger i steg 7. Förslag: ta in den filen redan i steg 6.
- test/blackjack/shared-table-client-snapshot.mjs ligger i steg 6 med koordinatorn, men fallet på rad 257 använder projectSharedRoomSnapshot, som kommer i steg 7. Det fallet får vänta.
- test/blackjack/shared-table-full.mjs ligger i steg 6, men fallet på rad 333 går genom kanalen (steg 7) och klientens kod (etapp 5, steg 2). Det flyttas till prov/hand i etapp 5, steg 2.
- test/games/rng-integration.mjs ligger i steg 2 för att skydda skon direkt, men fallet på rad 148 läser koordinatorn och revisionskedjan i steg 6. Det fallet får vänta.
- test/access/player-results.mjs ligger i grund/planbok/prov, steg 3, men fallet på rad 69 spelar genom blackjacks koordinator. Grund får inte läsa spel, och koordinatorn kommer i steg 6. Fallet måste byggas på rader i settlements.
- test/access/player-registration.mjs prövar tre delar: konton (steg 4), den signerade adressen (rad 140, steg 7) och inloggningssidan (rad 191-252, etapp 5, steg 2). Raden står på steg 4 och de andra platserna i aven.
- services/game/public/blackjack-entry.mjs är inloggningssidan, men flyttabellen lägger den i spel/blackjack/klient. Slutdomen för proven och målbildens avsnitt 5 lägger inloggningen i webben. Proven av sidan (player-registration.mjs och blackjack-entry-http.mjs) är därför lagda mot ytor/webb/prov.
- test/blackjack/blackjack-entry-http.mjs ligger i steg 7 för kravet att konto och saldo överlever omstart, men läser blackjack-entry.mjs, som kommer i etapp 5, steg 2. Fallet på rad 79 om säker returadress får vänta.
- test/access/game-entry-contract.mjs: slutdomen stryker rad 100-163, men presentation-startup.mjs är IN med kravet att bordet öppnar även när dealern inte kan visas. De andra proven som läser den filen raderas. Fallen på rad 131 och 142 bör därför bindas om i spel/blackjack/prov.
- test/operators/operator-portal-postgres.mjs är det enda IN-provet som läser packages/shared/image-signature.mjs. Filen flyttas till studions uppladdning, men slutdomen stryker fallet på rad 350. Kravet behöver ett prov hos den nya läsaren i etapp 6.
- test/operators/table-address-api.mjs ligger i steg 5, men fallen på rad 186 och 207 går genom motorns startfil och ingressen, som kommer i steg 7. Kravet på rad 186 behöver ny plats om webben svarar på adressen själv.
- test/operators/public-lobby.mjs ligger i etapp 5, steg 2, men fallet på rad 435 prövar den signerade kommandovägen, som flyttas till grund/ingress redan i etapp 4, steg 7. Det fallet bör tas in då.

## smaomraden

### Utan självklar plats

- tools/environments.json: hör hemma i driftregistret (nystart/drift.md i etapp 3, tjanster/DRIFT.md i etapp 8), men ingen av de platserna är tillåten i listan. Den står därför på verktyg, etapp 3 steg 0, och noten säger den riktiga platsen. Blob-lagret croupier-media-private saknas i filen och måste läggas till i registret (slutdomar/kontroll-verktyg-leverans.json).
- tools/render-services.json: slutdomen vill ha ett enda driftregister, men utrullningen behöver en maskinläsbar post att kontrollera mot. Vald plats är verktyg, etapp 4 steg 7. De gamla tjänsternas id:n måste skrivas i nystart/drift.md redan i etapp 3.
- apps/admin/lib/rooms/room-limit-profiles.mjs och .d.mts: lagda i spel/blackjack/kontrakt, etapp 4 steg 2, inte i ytor/webb. Skäl: både bolagets yta och studions steg 5 väljer gräns, och skyddsnat.md:29 (R7) räknar provet till insatsgränserna. Provet apps/admin/test/rooms/room-limit-profiles.test.mjs i uppdraget admin-prov bör få samma etapp och steg.
- tools/core-boundary.mjs: delas. Importläsaren går till verktyg/granser.ts i stommen. coreSha går till tjanster/spelserver i etapp 4 steg 7. Slutdomen säger spelpaketet, men coreSha läser filer med node:fs (rad 30 och 40), och det är förbjudet i spel/*/karna enligt regel 3.
- tools/db-snapshot.mjs: lagd i grund/databas, inte i verktyg. SQL får bara finnas i grund/, innehall/*/lagring.ts och prov/ (regel 4), och verktyg/ är bara för det som CI eller en utrullning startar.
- tools/check-migration-readiness.mjs: lagd i grund/databas/installera.ts, eftersom planen och bekräftelsen hör dit. Utrullningen i verktyg/ måste fråga samma kontroll i etapp 4 steg 7.
- tools/rng-sample.mjs: lagd i grund/slump, inte i verktyg, eftersom varken CI eller en utrullning startar den. Den körs för hand till ett labb.
- docs/operations/ENVIRONMENT-RESTORATION.md: lagd som ett avsnitt i grund/databas/LAS-MIG.md, etapp 7, när återställningen provas. Den kunde också stå i DRIFT.md. Gallringslistan (rad 247-252) måste sparas i driftregistret i etapp 3.
- docs/operations/DATABASE-ROLES.md: delas mellan grund/databas/LAS-MIG.md (Neons egenheter) och grund/databas/roller (SQL för överlämningen).
- packages/presentation/contracts/dealer-identity.mjs: lagd i innehall/dockor/kontroll.ts, etapp 5 steg 1, eftersom dealers.slug ägs där. Då finns regeln inte i etapp 4. Behöver provbolagets scen den tidigare får databasens spärr räcka.
- packages/presentation/runtime/game-overlay-layout.mjs: lagd i spel/blackjack/klient, eftersom sju platser är blackjack. Själva omräkningen genom kameran hör till visning/scen3d.
- services/studio-worker/lib/config.mjs: delas. Start och stopp går till tjanster/dealerworker, men rollkontrollen (rad 101-106) är SQL och går till grund/databas.

### Krockar

- packages/presentation/contracts/shared-room-replay.mjs har steg 7 i målbildens tabell, men services/game/games/blackjack/presentation/outbox-presentation.mjs:53 läser den och tas in i steg 6. Även test/blackjack/blackjack-table.mjs och test/blackjack/blackjack-presentation.mjs läser den. Jag följde tabellen (steg 7). Rättningen är att flytta filen till steg 6; den har inga egna importer.
- packages/presentation/contracts/room-game-config.mjs hamnar i spel/blackjack/kontrakt, men läses av fem filer som hör till publiceringen: room-game-config-api.mjs, presentation-room-api.mjs, room-game-publication.mjs, partner-assignment.mjs och partner-table-api.mjs, och av packages/operators/server/public-rooms.mjs. grund får inte läsa spel. Alla sex skrivs om, så gränserna ska skickas in av ytan enligt målbildens avsnitt 4.
- packages/studio-registry/server/storage-contract.mjs:4 (bind_om, uppdraget paket-ovrigt) läser också room-game-config.mjs, men bara utkasten på rad 15-26 som stryks. Importen ska klippas.
- packages/presentation/contracts/dealer-identity.mjs hamnar i innehall/dockor (etapp 5 steg 1), men läses av operator-rooms-contract.mjs och game-entry-selector.mjs i grund/publicering (etapp 4 steg 5) samt av packages/studio-registry/server/private-media-contract.mjs:2 och packages/navigation/game-entry.mjs:1. Både läsriktning och ordning bryts om importen följer med. Den ska klippas: lobbyn och spelingången väljer inte längre dealer, och filsökvägen per dealer (private-media-contract.mjs:10) byts.
- Containerjobbet: målbildens avsnitt 9 säger att CI-jobbet spelserver finns från etapp 4 steg 1, men containern och start.ts kommer först i steg 7 enligt avsnitt 12. Jag satte .github/workflows/product-container-check.yml till steg 7.
- tools/run-shared-table-qa.mjs tas in i etapp 4 steg 1 enligt tabellen, men importerar prov som hör till senare steg, till exempel test/blackjack/postgres-shared-table.mjs och test/blackjack/postgres-shared-command.mjs. Den nya riggen måste hitta proven i mappar i stället för att importera dem.
- apps/speech/package.json och apps/speech/server.mjs har etapp 4 steg 7, men stommen lägger redan i etapp 3 in tjanster/realtidskanal med en hälsofråga. Stommens ingång behöver samma egna listen(), och filerna förs ihop i steg 7.
- packages/presentation/contracts/operator-rooms-contract.mjs läses av lobbyn i webbläsaren, men mappen grund/publicering har också databaskod. Regel 7 kräver därför att formen är ren kod med en egen dörr i package.json.

## spelklient-webb

### Utan självklar plats

- services/game/public/blackjack-entry.mjs: målbilden (avsnitt 12, etapp 5 punkt 2) lägger den i spel/blackjack/klient och det har jag följt. Filen är spelarens vanliga inloggning och registrering och hör inte till blackjack. ytor/webb/app/logga-in vore naturligare och löser två krockar.
- apps/web/next.config.mjs, apps/web/package.json, apps/web/tsconfig.json: lagda i etapp 3, steg 0, eftersom stommen har en Next-app i ytor/webb och säkerhetsrubrikerna ska gälla från första sidan. Målbilden säger att inget flyttas i etapp 3, så stommen skriver egna versioner med de gamla som facit. Annars blir det etapp 5, steg 2.
- apps/web/app/layout.tsx, apps/web/app/page.tsx: stommen har en egen enkel sida. De gamla filernas beteende tas in i etapp 5, steg 2, när visning/utseende finns, och ersätter stommens filer.
- apps/web/postcss.config.mjs: lagd i etapp 5, steg 2, eftersom stilfilen i visning/utseende kommer i steg 1. Sättet är flytta, men stommens kontroll förbjuder ny JavaScript, så filen kräver undantag eller nytt filslut.
- services/game/public/index.html: delad. Upplysningen om AI-dealer och demo hör till bordssidan i ytor/webb/app/(spelare), och bordets delar till spel/blackjack/klient.
- apps/web/app/play/profil/page.tsx, apps/web/app/play/historik/page.tsx: målbilden nämner inte sidorna. Jag har lagt dem i ytor/webb/app/(spelare)/profil och /historik, vilket ändrar adressen från /play/profil och /play/historik.
- apps/web/lib/server-ui.mjs: bär både bordssidans tillträde och inloggningens rubriker, så den har två platser: ytor/webb/app/(spelare) och ytor/webb/app/logga-in.
- apps/web/test/platform-ui.mjs, apps/web/test/table-address.mjs, apps/web/test/game-entry.mjs: proven rör flera mappar men ligger i ytor/webb/prov, som skyddsnätets tabell säger, och inte i prov/hand. Delar av dem hör till grund/ingress, grund/publicering och spel/blackjack/prov, som står i aven.
- apps/web/test/platform-websocket.mjs: ligger i webbens provmapp i dag men provar bryggan, så den följer realtidskanalen till tjanster/realtidskanal/prov i etapp 4, steg 7.

### Krockar

- Läsriktning och regel 7: services/game/public/blackjack-entry.mjs (rad 2) i spel/blackjack/klient läser services/game/public/player-account-rules.mjs, som målbilden lägger i grund/konton. Klienten får inte läsa grund. Noten säger att ytor/webb skickar in reglerna; att lägga filen i ytor/webb/app/logga-in löser det också. grund/konton behöver i båda fallen en ren dörr som webbläsaren får använda.
- Läsriktning: services/game/public/blackjack-entry.mjs (rad 1) och services/game/public/shared-room-app.mjs (rad 11) läser packages/navigation/game-entry.mjs. Hamnar den i ytor/webb, som målbilden säger om omdirigeringen mellan sidor, läser spel uppåt. Noterna säger att returadressen och vägen till inloggningen skickas in av ytor/webb.
- Ordning: test/blackjack/shared-table-full.mjs (rad 11-12, uppdraget prov-ovrigt) provar bord och kanal från etapp 4 men läser shared-room-command-client.mjs och shared-room-waiting.mjs, som kommer i etapp 5, steg 2. Provet måste delas eller vänta, eller så tas de två filerna in tidigare. Båda saknar importer.
- Ordning: test/speech/generated/platform-native-websocket.mjs (rad 21) hör till realtidskanalen i etapp 4, steg 7, men läser shared-room-client.mjs från etapp 5, steg 2. Fallet med den riktiga klienten måste vänta.
- Ordning: test/operators/public-lobby.mjs (rad 10) läser apps/web/lib/player-area.mjs från etapp 5, steg 2. Läggs provet hos grund/publicering i etapp 4 måste den delen vänta.
- Ordning: apps/web/test/platform-ui.mjs har fall som skyddar grund/ingress (rad 510) redan i etapp 4, steg 7, men filen läser proxy.ts och server-ui.mjs från etapp 5. Tas inte det fallet in tidigare är ingressens exakta gränser oprovade under etapp 4.

## spelmotor

### Utan självklar plats

- services/game/package.json: nämns inte i målbildens flyttabell. Jag valde tjanster/spelserver/package.json och även grund/databas/package.json, i etapp 4 steg 1. Skälet: databaspoolen i steg 1 hämtar pg genom filen (services/game/storage/postgres-store.mjs:12), och målbilden avsnitt 9 låter CI-jobbet spelserver gälla från steg 1. Resten av spelservern kommer först i steg 7.
- services/game/games/core-boundary.json: nämns inte i flyttabellen. Jag valde granser.json i roten, etapp 3 steg 0, eftersom stommen redan har den filen. Samma fillista behövs i etapp 4 steg 7, när start.ts räknar coreSha.
- services/game/games/blackjack/table/ports.mjs: målbilden nämner filen i både steg 3 och steg 6. Jag satte steg 6 och grund/spelbord, med grund/planbok i aven. WalletDenied och ledgerKey måste tas ut redan i steg 3.
- services/game/studio/studio-game-commands.mjs: målbilden säger både grund/planbok och databasfunktionerna. Jag satte grund/planbok, med grund/databas i aven. Det mesta av koden bör hamna i databasfunktionen som spärrar en spelare.
- services/game/shared-room/shared-room-access.mjs och services/game/access/partner-operator.mjs: de delar en rad med två platser i målbilden. Jag läste det som kanalen för den första och grund/bolag för den andra. Regeln om spelarens bolag finns då bara i grund/bolag.
- services/game/shared-room/shared-room-command-contract.mjs: målbilden säger bara mappen spel/blackjack/kontrakt. Jag valde filnamnet kommandon.ts ur trädet i avsnitt 2.

### Krockar

- Ordning: services/game/games/blackjack/table/postgres-wallet.mjs (4.3) läser table/ports.mjs (4.6). Löses när WalletDenied och ledgerKey tas ut till grund/planbok i steg 3 och plånboken får egna feltyper.
- Ordning och riktning: services/game/storage/async-player-auth.mjs och services/game/storage/shared-command-auth.mjs (grund/konton, 4.4) läser services/game/access/partner-operator.mjs (grund/bolag, 4.7). Konton får inte läsa bolag. Importen gäller bara partnernycklar och faller med dem.
- Riktning: services/game/storage/async-player-auth.mjs (grund/konton) läser packages/storage/server/player-operator.mjs, som målbilden lägger i grund/planbok. Planboken läser konton, inte tvärtom. Spelarens bolag måste läsas ur raden direkt eller lämnas av databasen.
- Tabellägare: services/game/player/player-profile.mjs ska till grund/konton och ändrar visningsnamn och språk. Språket (locale) ligger i play.players (nystart/malbild/datamodell.md:56), som grund/planbok äger och där webben inte får skriva (rad 216). Ledaren behöver välja: flytta locale till accounts, eller låta spelservern eller en databasfunktion skriva det. Profilen läser också saldot ur samma tabell.
- Riktning: services/game/games/blackjack/table/postgres-runtime.mjs (grund/spelbord) läser koordinatorn i spel/blackjack/spelbord (rad 2). Koordinatorn måste skickas in av spelservern.
- Riktning: services/game/games/blackjack/presentation/postgres-receiver.mjs (grund/spelbord) läser presentation/outbox-presentation.mjs (spel/blackjack/spelbord). Översättaren skickas in som argument. Båda tas bort i steg 8.
- Riktning: services/game/games/blackjack/table/audit-chain.mjs (grund/spelbord) läser packages/shared/blackjack-shoe-rules.mjs och shoe-proof.mjs (spel/blackjack/karna). Löses när shoeClosingEvidence och SHOE_RESERVE_POLICY går till spel/blackjack/spelbord och digest till grund/slump/kvitto.ts.
- Ordning: services/game/games/blackjack/presentation/outbox-presentation.mjs (4.6) läser packages/presentation/contracts/shared-room-replay.mjs, som målbilden lägger i 4.7. Ta in shared-room-replay redan i steg 6, eller klipp importen.
- Ordning: services/game/studio/studio-game-commands.mjs (4.3) läser packages/studio-access/studio-access-policy.mjs, som målbilden lägger i 4.4. Rollen måste prövas på annat sätt när filen skrivs om, eller läggas till i steg 4.
- Riktning och ordning: services/game/operators/table-address-api.mjs (grund/publicering, 4.5) läser packages/navigation/game-entry.mjs, som är omdirigering mellan sidor och hör till ytor/webb i etapp 5. Importen faller när uppslaget går mot games.address. Omdirigeringen från ett gammalt namn måste då göras av sidan i webben.
- Sättet skiljer sig: uppdrag.json säger flytta för table/ports.mjs, table/audit-chain.mjs och shared-room/shared-room-command.mjs, men målbildens tabell säger bind om. Enligt målbilden gäller tabellen. I shared-room-command.mjs är det kravet på blackjack-table/1 på rad 118 som måste bort.
