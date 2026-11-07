'use client';
import { createContext, useContext } from 'react';
import { studioUrl } from '../lib/base-path.mjs';

/** Väntar in alla lager innan en bildruta räknas som ritad (exportens setTime). */
export type FrameBarrier = { track: (label: string, promise: Promise<unknown>) => void; settle: () => Promise<void>; errors: string[] };
export function createBarrier(): FrameBarrier {
  const pending = new Set<Promise<unknown>>();
  const errors: string[] = [];
  return {
    errors,
    track(label, promise) {
      const tracked = promise.catch(error => { errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`); });
      pending.add(tracked);
      void tracked.finally(() => pending.delete(tracked));
    },
    async settle() { while (pending.size) await Promise.allSettled([...pending]); },
  };
}
export const BarrierContext = createContext<FrameBarrier | null>(null);
export const useBarrier = () => useContext(BarrierContext);

/**
 * Exportlägets upplösning för dukar som mäter sin storlek på skärmen (3D-rummet): visas scenen
 * förminskad i webbläsarens export (CSS-px per scenpixel < 1) multipliceras dukens pixeltäthet med
 * det inversa värdet, så att den ritar lika många pixlar som i den lokala exporten. Förval 1.
 */
export const ExportResolutionContext = createContext(1);
export const useExportResolution = () => useContext(ExportResolutionContext);

/**
 * /studio/api/media/<path>, en kodad del i taget (fetch och <img> prefixas inte av Next). Med filens
 * sha256 blir adressen ?v=<sha256>: på webben cachar webbläsaren den då ett år, eftersom servern bara
 * svarar så när indexet pekar på exakt de byten (lib/storage/blob.mjs).
 */
export const mediaUrl = (path: string, sha256?: string | null) => {
  const url = studioUrl(`/api/media/${path.split('/').map(encodeURIComponent).join('/')}`);
  return sha256 && /^[0-9a-f]{64}$/.test(sha256) ? `${url}?v=${sha256}` : url;
};

/** Väntetiden för en videos första ruta: på webben kan ett klipp behöva hämtas ur lagret först. */
export const MEDIA_LOAD_MS = 30_000;

const images = new Map<string, Promise<void>>();
/** Laddar och avkodar en bild en gång; SVG-elementet ritar sedan ur cachen. */
export function preloadImage(url: string): Promise<void> {
  let promise = images.get(url);
  if (!promise) {
    promise = new Promise<void>((resolve, reject) => {
      const image = new Image();
      image.onload = () => { image.decode().then(resolve, resolve); };
      image.onerror = () => { images.delete(url); reject(new Error(`Bilden kunde inte laddas: ${url}`)); };
      image.src = url;
    });
    images.set(url, promise);
  }
  return promise;
}

/** Två animationsrutor: React har ritat och webbläsaren har målat. */
export const nextPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
