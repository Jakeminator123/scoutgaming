// Scenens format: allt som ska synas på bordet, och bara det. Bara typer.
//
// Scenen går ut till spelaren. Därför bär den aldrig person, underlag, rättighet, källa eller licens.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import type { Schemarad, Uppgift } from '@scout/innehall-rorelsescheman/format';

/**
 * Exakt ett slag. `stillbild` har ingen dealer som rör sig.
 *
 * Dockan pekas ut med id och version. `riggversion` sätts av den som gjorde dockan: formatet känner inte till någon viss
 * docka eller rigg, så en ny rigg är ett nytt värde och inget nytt format. Den skrivs som ett id och bär aldrig ett namn på en
 * person. `fil` är adressen till dockan.
 */
export type Scendealer =
  | { readonly slag: 'docka'; readonly docka: string; readonly version: number; readonly riggversion: string; readonly fil: string }
  | { readonly slag: 'film'; readonly filmdealer: string; readonly version: number }
  | { readonly slag: 'stillbild' };

export type Bordsscen = {
  readonly sceneId: string;
  readonly version: number;
  readonly dealer: Scendealer;
  readonly bord: Bord;
  /** Versionen av bordets mått och av kortens platser som scenen är gjord för, skrivna som id. */
  readonly mattversion: string;
  readonly platsversion: string;
  readonly bakgrund: Bakgrundsvisning;
  /** Skon och slasken har samma form som bordet, annars ligger korten fel. */
  readonly sko: Tillbehor;
  readonly slask: Tillbehor;
  readonly stol: Tillbehor | null;
  /** Bilden som visas innan scenen är klar, eller när den inte kan ritas. Null tills den är tagen. */
  readonly stillbild: string | null;
};

/**
 * En rad i schemat som scenens docka kan spela, med filen som är bakad för just den dockan. Ankarnas versioner och slutordet är
 * små nummer som bara gäller inom scenen, och stämningen är en av spelets. Ingen text som en utvecklare skriver följer med, och
 * inte heller personen, källan, licensen, rättigheten eller rörelsens id.
 */
export type Scenrorelse = Pick<
  Schemarad, 'handling' | 'mal' | 'kravs' | 'fran' | 'till' | 'rutor' | 'val' | 'hurOfta' | 'slutord' | 'stamning' | 'styrs'
> & { readonly fil: string };

/**
 * Scenen som spelarens bord ritar den. `filer.bord` är bordets 3D-fil och `filer.dockaTelefon` dockans lättare fil, båda null
 * när filen saknas. `rorelser` står i schemats ordning, utan bortvalda och utan dem vars fil inte når spelaren. En film och en
 * stillbild har inga.
 */
export type Spelscen = Bordsscen & {
  readonly filer: { readonly bord: string | null; readonly dockaTelefon: string | null };
  readonly rorelser: readonly Scenrorelse[];
};

/** Bakgrunden och bordet som bolaget valde, ur spelets version. Null är scenens egen. */
export type Scenbyte = { readonly bakgrund: string | null; readonly bord: string | null };

export type Dealerslag = Scendealer['slag'];

/** Rätten till rörelserna eller klippen i en scen: klar, oklar eller spärrad. */
export type Rattighet = 'cleared' | 'unclear' | 'blocked';

/** Det scenversionen bär i kolumnen placement. `riggversion` finns bara när scenen har en docka. */
export type Placering = { readonly mattversion: string; readonly platsversion: string; readonly riggversion?: string };

/** En scen i en lista, i sin senaste godkända version. */
export type Scenval = {
  readonly sceneId: string;
  readonly version: number;
  readonly namn: string;
  readonly slag: Dealerslag;
  readonly stillbild: string | null;
  readonly rattighet: Rattighet;
};

/** En av bolagets scener med en dealer, i den version som är valet. `form` är bordets form, och `forval` scenens egna delar. */
export type Dealerscen = {
  readonly sceneId: string;
  readonly version: number;
  readonly form: string;
  readonly forval: { readonly bakgrund: string; readonly bord: string };
};

/**
 * `id` är dealerns, eller scenens när den saknar dealer. `sceneId`, `version`, `form` och `forval` är den scens som bolaget fick
 * senast med dealern. `scener` är alla bolagets scener med den, och `perScen` är samma scener med sina egna uppgifter, båda med
 * den senast tilldelade först. Ingen av dem är prövad: `provaScen` säger om en scen får läggas ut. `bild` är stillbilden ur den
 * första av scenerna som har en.
 */
export type Dealerval = Dealerscen & {
  readonly id: string;
  readonly namn: string;
  readonly slag: Dealerslag;
  readonly bild: string | null;
  readonly rattighet: Rattighet;
  readonly scener: readonly string[];
  readonly perScen: readonly Dealerscen[];
};

/** `bild` är telefonens bild om den finns. Den är null för färg och studio, som ritas ur `visning`. */
export type Bakgrundsval = {
  readonly id: string;
  readonly namn: string;
  readonly bild: string | null;
  readonly visning: Bakgrundsvisning;
};

/** `bild` är stillbilden ur den första scenen med bordet som har en och vars dealer inte är spärrad. Annars är den null. */
export type Bordsval = { readonly bild: string | null; readonly bord: Bord };

/** Det ett bolag får välja mellan. Varje dealers förval finns i listorna. */
export type Bolagsval = {
  readonly dealers: readonly Dealerval[];
  readonly bakgrunder: readonly Bakgrundsval[];
  readonly bord: readonly Bordsval[];
};

/**
 * Raderna i studions bibliotek som en utvecklare har lagt till. `visning` är null när en av bakgrundens bilder är borta, och en
 * bakgrund som `saknarLicens` går att välja men inte att lägga ut. `egenFil` är sant också när bordets 3D-fil är borta, och då är
 * `fil` null. Bara för studion. Källan, licensens text och kontot följer aldrig med.
 */
export type Bibliotek = {
  readonly bakgrunder: readonly {
    readonly id: string; readonly namn: string; readonly visning: Bakgrundsvisning | null; readonly saknarLicens: boolean;
  }[];
  readonly bord: readonly { readonly bord: Bord; readonly egenFil: boolean; readonly fil: string | null }[];
};

/**
 * En rörelse som scenens docka kan spela: schemats handling och mål, och läget. `obakad` är inte gjord för dockan, `borta` har en raderad fil, och `privat` har en
 * fil utanför det publika lagret, så att den aldrig når spelaren. Bara `klar` går att spela.
 */
export type Dockrorelse = Uppgift & { readonly lage: 'klar' | 'obakad' | 'borta' | 'privat' };

/**
 * Dockan i scenens version. `rorelser` är schemats rader i ordning. En bortvald rad spelas aldrig och är inte med. `uppgifter` är
 * allt som en docka ska kunna: varje handling med varje mål. De kommer ur standard-1 och aldrig ur scenens eget schema, som
 * annars hade godkänt sina egna luckor.
 */
export type Dockunderlag = {
  readonly godkand: boolean;
  readonly rorelser: readonly Dockrorelse[];
  readonly uppgifter: readonly Uppgift[];
};

/**
 * Det som avgör om en låst scen får läggas ut, läst ur databasen av `lasScenunderlag`. Bara för servern. `scen` är scenen som
 * spelaren skulle få den, också när den har brister. Formen är bordets, och `valtBordsform` hör till bordet som bolaget
 * valde. Den är null när scenens eget bord gäller. `raderade` är de delar vars fil är borta, till exempel "bakgrunden", och
 * `privata` är de vars fil finns men inte i det publika lagret, så att den aldrig når spelaren. `docka` är null för en film
 * och en stillbild. `nyare` är scenens högsta senare version med en godkänd dealer, eller null när den här är den senaste. En
 * spärrad version räknas inte.
 */
export type Scenunderlag = {
  readonly sceneId: string;
  readonly version: number;
  readonly slag: Dealerslag;
  readonly rattighet: Rattighet;
  readonly bordsform: string;
  readonly valtBordsform: string | null;
  readonly scen: unknown;
  readonly raderade: readonly string[];
  readonly privata: readonly string[];
  readonly docka: Dockunderlag | null;
  readonly nyare: number | null;
};

/**
 * En låst version som har ett klipp. `valbar` säger att ett bolag kan välja scenen, och då får det just den versionen. Vilket bolag
 * står aldrig här. Går rakt in i `lasAnvandning` i grund/publicering och `friaVersioner` i grund/filer.
 */
export type Klippscen = { readonly sceneId: string; readonly sceneVersion: number; readonly valbar: boolean };

/**
 * Valen i studions steg 4, med samma korta koder som i adressen. En filmdealer står som sitt id, så att raderingen av en person
 * hittar utkastet. Här står aldrig ett namn.
 */
export type Scenutkast = {
  readonly dealer: string;
  readonly bakgrund: string;
  readonly bord: string;
  readonly sko: string;
  readonly slask: string;
};

/**
 * Scenen så som den är sparad i studion. `utkast` är null för en scen som låstes utanför studion. Har scenen en låst version når ett
 * nytt `namn` chefen och bolagen först när scenen läggs ut.
 */
export type Sparadscen = { readonly id: string; readonly namn: string; readonly utkast: Scenutkast | null; readonly revision: number };

/**
 * En scen i studions lista. `utlagd` är en scen med en låst version som minst ett bolag har, och `andrad` en sådan med ett utkast
 * eller ett namn som inte är det som lades ut.
 *
 * `last` är den senaste låsta versionen, med namnen på bordet och bakgrunden. `dealer` är en filmdealers id, annars null.
 * `bild` är sökvägen till versionens bild i det publika lagret, och null utan bild. `sparad` är när namnet eller valen senast
 * sparades. Att lägga undan scenen ändrar den inte.
 */
export type Scenpost = Sparadscen & {
  readonly lage: 'utkast' | 'utlagd' | 'andrad';
  readonly undanlagd: boolean;
  readonly sparad: Date;
  readonly last: {
    readonly slag: Dealerslag; readonly dealer: string | null; readonly bord: string; readonly bakgrund: string; readonly bild: string | null;
  } | null;
};

/** `scen` är det som är sparat nu. Vid `krock` är det någon annans, och inget skrevs. Vid `oforandrat` skrevs inte heller något. */
export type Sparsvar = { readonly utfall: 'sparat' | 'oforandrat' | 'krock'; readonly scen: Sparadscen };
