// Filmklippets format: en bit film där dealern gör en sak, med det som behövs för att spela den över bordet. Bara typer.
//
// Fälten är desamma som i databasens film_clips. Rutorna räknas från 0, i klippet om inget annat står. Ett klipp säger aldrig
// vilken valör kortet har, vem personen är eller var filen ligger.
import type { Fyrhorning, HandNr, Plats } from '@scout/innehall-bord/format';
import type { Ankare, Kallhand } from '@scout/innehall-rorelser/format';

/** `gron` har grön bakgrund. `mask` har bilden överst och en lika stor mask under: vitt syns, svart är genomskinligt. */
export type Genomskinlighet = 'gron' | 'mask';

export type Filmklipp = {
  readonly id: string;
  /** Dealerns id. */
  readonly dealer: string;
  /** Vad dealern gör. Listan över handlingar är spelets. */
  readonly handling: string;
  /** Null när klippet inte hör till någon plats. Dealerns kort har varken plats eller hand. */
  readonly plats: Plats | null;
  readonly hand: HandNr | null;
  /** Handen som en delning tar kortet från. Saknas när det är handen närmast före, och på allt annat än en delning. */
  readonly franHand?: Kallhand;
  readonly kort: number | null;
  readonly riktning: 'ut' | 'in' | null;
  readonly fran: Ankare;
  readonly till: Ankare;
  /** Klippets rutor i tagningen som det är kapat ur. */
  readonly tagning: { readonly forsta: number; readonly sista: number } | null;
  /** Rörelsen som filmen följer, och dockans rutor i den. */
  readonly rorelse: { readonly id: string; readonly version: number; readonly forsta: number; readonly sista: number } | null;
  /** Rutan där kortet går över till andra handen. */
  readonly handbyte: number | null;
  /** Rutan där kortet lämnar handen. */
  readonly slappruta: number | null;
  readonly metod: 'docka-filmad' | 'genererad-dockfilm' | 'genererad-ankarbild' | 'filmad-person';
  /** Bara för de genererade metoderna, och där alltid. */
  readonly kvalitet: 'prov' | 'slutlig' | null;
  readonly gjordUr: { readonly klipp: string; readonly satt: 'flyttat-kort' | 'baklanges' } | null;
  readonly rutor: number;
  readonly bilderPerSekund: number;
  /** Bildens storlek utan masken. Filen är dubbelt så hög när klippet har mask. Sparas i `crop`, med utsnittet. */
  readonly bild: { readonly bredd: number; readonly hojd: number };
  /** Var i kamerans bild filmen ligger, i kamerans punkter. */
  readonly utsnitt: { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
  readonly genomskinlighet: Genomskinlighet;
  /** Klipp ur olika generationer spelas aldrig ihop. */
  readonly generation: string;
  readonly kamera: string;
  /** Samma form som `Bordsmatt.form`. */
  readonly bordsform: string;
  readonly rattighet: 'unclear' | 'cleared' | 'blocked';
  readonly granskning: 'pending' | 'approved' | 'rejected';
};

/**
 * Var klippets kort är i varje ruta av filmen: fyra hörn i meter, i kortHorn:s ordning. `drag` är ett kort var, i den ordning de
 * syns, och `nr` räknas från 1. En ruta är null när just det kortet inte syns.
 */
export type Kortspar = {
  readonly form: 1;
  readonly bilderPerSekund: number;
  readonly drag: readonly { readonly nr: number; readonly rutor: readonly (Fyrhorning | null)[] }[];
};

/** Filen bredvid filmen som säger vad klippet är. */
export type Uppgiftsfil = { readonly klipp: Filmklipp; readonly spar: Kortspar | null };

/**
 * Klippet som spelaren får det, ur en låst scen. Det säger aldrig vilken dealer eller person det är, och bär inget id, ingen
 * rättighet och ingen metod. Ankarnas versioner och slutordet är små nummer som bara gäller i scenen, och stämningen är en av
 * spelets. `film` och `spar` är adresser i det publika lagret, och `spar` är en fil med ett `Kortspar`.
 */
export type Scenklipp = Pick<
  Filmklipp,
  | 'handling' | 'plats' | 'hand' | 'franHand' | 'kort' | 'riktning' | 'fran' | 'till' | 'rutor' | 'bilderPerSekund' | 'bild' | 'utsnitt'
  | 'genomskinlighet' | 'slappruta'
> & {
  readonly val: 'forval' | 'variant';
  /** Bara för en variant. */
  readonly hurOfta: 'sallan' | 'ibland' | 'ofta' | null;
  readonly slutord: string | null;
  readonly stamning: string | null;
  readonly styrs: boolean;
  readonly film: string;
  readonly spar: string | null;
};
