// Felen när en spelares konto skapas eller spärras. Bara på svenska, som sidorna.
import type { SpelarkontoKod } from '@scout/grund-planbok/konto';

/** En mening per kod. En kod som saknas är ett typfel. */
export const spelarkontofel: Readonly<Record<SpelarkontoKod, string>> = {
  upptaget: 'Användarnamnet eller e-posten används redan. Välj något annat.',
  finns: 'Spelaren finns redan, med andra uppgifter. Ladda om sidan och försök igen.',
  saknas: 'Spelaren eller bolaget finns inte längre.',
  stangt: 'Spelarens konto är stängt och går inte att öppna igen.',
  pagaende_spel: 'Spelaren är mitt i en runda. Försök igen när den är slut.',
  nekad: 'Du får inte ändra spelarens konto.',
};
