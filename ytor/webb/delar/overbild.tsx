import Image from 'next/image';

/**
 * En bild över en ritad, som fyller samma ruta. Rutan är relative. Ingen egen bredd eller höjd: då visar webbläsaren ingenting när
 * bilden inte laddar, i stället för sin trasiga ikon, och ritningen syns. bild är adressen ur bildadress.
 */
export function Overbild({ bild }: { bild: string | null }) {
  if (bild === null) return null;
  // unoptimized: Next hade annars hämtat bilden från webbens egen adress, där den inte finns.
  return (
    <Image src={bild} alt="" width={1280} height={720} unoptimized className="absolute inset-0 size-auto max-h-full min-h-full max-w-full min-w-full object-cover object-top" />
  );
}
