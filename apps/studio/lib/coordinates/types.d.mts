// Typer för koordinatfilerna (README §6). Bara typer; ingen körbar kod.
import type { DealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import type { BackgroundPan } from '../../../../packages/presentation/contracts/background-pan.mjs';

export type Kind = 'background' | 'table' | 'chair' | 'dealer' | 'scene';
export type Layout = 'desktop' | 'mobile';
export type Point = [number, number];
export type Rect = [number, number, number, number];
export type MediaRef = { path: string; sha256: string; source?: string | null; width?: number; height?: number; [key: string]: unknown };

export type RoomAnchors = Partial<{
  lamp: Point; lampPool: Point; music: Point; record: Point; mirror: Point; dust: Point; guestOrigin: Point;
  lampHit: Rect; musicHit: Rect; curtainLeft: Rect; curtainRight: Rect; leaves: Rect; chair: Rect;
  guestQuad: Point[]; guestScale: number; projector: { hit: Rect; screen: Rect; lens: Point };
}>;
export type RoomModel = {
  schemaVersion?: number; units: 'metres';
  dimensions?: { width: number; depth: number; eaves: number; ridge: number; estimated?: boolean };
  camera: { position: [number, number, number]; target: [number, number, number]; fov: number };
  performance?: { dprWithDealer: number; dprWithoutDealer: number; ambientFps: number; chairFps: number; shadowMapSize: number };
  objects: Record<string, [number, number, number]>;
};
/** Bakgrundsloop (README §7): video utan ljud som ritas i stället för stillbilden, i bakgrundsramen med cover. */
export type BackgroundLoop = MediaRef & { width: number; height: number; fps: number; frames: number; durationMs: number; hasAudio: false };
export type BackgroundDoc = {
  schemaVersion: 1; kind: 'background'; id: string; label?: string; renderer: 'image' | 'three';
  media?: MediaRef; frame: { width: number; height: number }; anchors?: RoomAnchors;
  camera?: Record<string, number>; events?: string[]; eventLabels?: Record<string, string>;
  look?: { guests?: 'figure' | 'shadow'; clock?: 'dial' | 'reflection' };
  model?: string; roomModel?: RoomModel; assets?: Record<string, MediaRef>;
  loop?: BackgroundLoop | null;
  /** Panorering i spelets form (experience.pan): på/av, räckvidd per vy, återcentrering och zoom. */
  pan?: BackgroundPan;
};
export type TablePoint = { x: number; y: number };
export type TablePlacement = { width: number; x: number; y: number };
export type TableAnchors = { cardWidth: number; dealer: TablePoint; seats: { card: TablePoint; bet: TablePoint }[] };
export type FilmTemplate = {
  schema: 'scoutgaming-table-template/1';
  tableGraphic: { width: number; height: number; tablePxPerFilmPx: number; filmPxPerTablePx?: number; coversFilmPx: { x0: number; x1: number; y0: number; y1: number } };
  [key: string]: unknown;
};
export type TableDoc = {
  schemaVersion: 1; kind: 'table'; id: string; label?: string;
  media: MediaRef & { width: number; height: number };
  pivot: { x: 0.5; y: 0 }; contactFraction: number;
  layouts: Record<Layout, { placement: TablePlacement; anchors: TableAnchors }>;
  filmTemplate: FilmTemplate | null; calibration?: { status: string; description?: string };
  palette?: Record<string, string>;
};
export type ChairLayout = { x: number; y: number; width: number };
export type ChairDoc = {
  schemaVersion: 1; kind: 'chair'; id: string; label?: string;
  media: MediaRef & { width: number; height: number }; model?: MediaRef | null;
  layouts: Record<Layout, ChairLayout>; transform: number[] | null; calibrationId: string | null;
};
/** Klippets roll i facket (klippkartans role): standard (förval) eller variant, t.ex. ett vilobeteende. */
export type ClipRole = 'standard' | 'variant';
export type DealerClip = {
  slot: string; path: string; sha256: string; frames?: number | null; sourceFit?: DealerSourceFit | null; fullScene?: boolean;
  /** Utan fält är klippet standard. Sekvensen väljer en variant med `variant` eller `behaviour: true`. */
  role?: ClipRole | null; behaviour?: boolean; [key: string]: unknown;
};
export type DealerDoc = {
  schemaVersion: 1; kind: 'dealer'; id: string; label?: string;
  plane: { width: number; height: number; fps: number };
  chroma: { color: string; threshold: number; softness: number; propCut?: { x: number; y: number } };
  body: { crownY: number; handY: number; waistY: number; cropHeight: number };
  card: { width: number; height: number };
  positions?: Record<string, { cx: number; cy: number }>;
  reference?: MediaRef | null; clips: DealerClip[];
  lounge?: { desktop?: { scale: number }; mobile?: { scale: number } };
};
export type SceneDoc = {
  schemaVersion: 1; kind: 'scene'; id: string; label?: string;
  background: string; table: string; chair?: string | null; dealer?: string | null;
  view?: Layout; tableFront?: boolean;
  events?: { auto: boolean; pace: 'calm' | 'normal' | 'demo'; ids: string[] };
  sequence?: { slot: string; clip?: number | string; variant?: number | string; behaviour?: boolean; holdMs?: number; loops?: number; [key: string]: unknown }[];
  /** Vilan i holdMs: med variants: true blandas fackets varianter in deterministiskt (fröet = stegets index). */
  idle?: { variants?: boolean } | null;
  export?: { width: number; height: number; fps: number; durationMs?: number };
  interactive?: Partial<InteractiveState>;
};
/** Klickbara lägen i scenen. I fast tid kommer de ur scenfilen; i live ur klicken. */
export type InteractiveState = {
  lampOn: boolean; musicOn: boolean; projectorOn: boolean; curtainsOpen: boolean; neon: number;
  /** Starttider (ms på scenens klocka) för stolens gungning eller snurr. */
  chairSwings: number[];
};
export type CoordinateDoc = BackgroundDoc | TableDoc | ChairDoc | DealerDoc | SceneDoc;
/** etag: filens version för If-Match; source: repots standardfil eller lagret (Blob på Vercel). */
export type ListedCoordinate<T = CoordinateDoc> = { id: string; doc: T | null; error: string | null; etag?: string | null; source?: 'repo' | 'store' };
export type CoordinateLists = {
  background: ListedCoordinate<BackgroundDoc>[]; table: ListedCoordinate<TableDoc>[]; chair: ListedCoordinate<ChairDoc>[];
  dealer: ListedCoordinate<DealerDoc>[]; scene: ListedCoordinate<SceneDoc>[];
};
export type MediaIndexEntry = {
  sha256: string | null; expectedSha256: string; bytes: number | null; width?: number | null; height?: number | null;
  durationSec?: number | null; frames?: number | null; fps?: number | null;
  source: string | null; status: 'ok' | 'missing' | 'sha-mismatch' | 'source-missing'; coordinates: string[]; error?: string;
  /** Bara i lagret på Vercel: objektets nyckel, typ, ljud och vem som mätte (ffprobe lokalt, annars webbläsaren). */
  key?: string; contentType?: string; hasAudio?: boolean | null; measuredBy?: 'ffprobe' | 'client'; uploadedAt?: string;
};
export type MediaIndex = { schemaVersion: 1; generatedAt: string; files: Record<string, MediaIndexEntry> };
