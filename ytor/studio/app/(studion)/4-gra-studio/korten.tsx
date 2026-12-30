import { graStudio as ord } from '../../../texter/gra-studio.ts';
import { Kommande } from './kommande.tsx';

/** Platsen för korten: tryck på ett kort och se det delas (PR 5b). */
export const Korten = () => <Kommande {...ord.korten} />;
