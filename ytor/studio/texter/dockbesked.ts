// Vad kontrollen av en färdig docka säger, en mening per brist. Det enda stället: steg 1, steg 2 och Prova egen docka läser dem här.
import type { Dockbrist, Handprofil } from '@scout/innehall-dockor/format';

/** Ordagrant ur planen för egna dockor. */
export const dockbesked: Readonly<Record<Dockbrist, string>> = {
  olaslig: 'Filen går inte att läsa. Hämta den på nytt ur games och försök igen.',
  'ror-sig-inte': 'Dockan kan inte röra sig som den är. Gör om den i games, eller välj Bygg som docka när den finns.',
  'ogon-mun': 'Ögonen eller munnen rör sig inte. Dockan går att titta på men inte att använda.',
  handstorlek: 'Händerna känns inte igen, så dealern kan inte dela kort än. Välj handstorlek.',
  'for-tung': 'Dockan är för tung för en telefon. Gör en lättare i games.',
};

export const namnBort = 'Ett namn togs bort ur filen.';

/** Storlekarna i Välj handstorlek. Måtten står i innehall/rigg/handprofiler.json. */
export const handstorlekar: Readonly<Record<Handprofil, string>> = { man: 'Stora händer', prov70: 'Mellanstora händer', kvinna: 'Små händer' };
