import { graStudio as ord } from '../../../texter/gra-studio.ts';

/** En plats som en senare leverans fyller: vad den ska göra, och att den kommer. */
export const Kommande = ({ rubrik, rad }: { rubrik: string; rad: string }) => (
  <section className="min-w-0">
    <h2 className="text-lg">{rubrik}</h2>
    <p className="mt-1 text-base text-svag">
      {rad} {ord.kommer}
    </p>
  </section>
);
