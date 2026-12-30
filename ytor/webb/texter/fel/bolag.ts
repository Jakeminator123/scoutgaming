// Felen när chefen eller bolaget ändrar bolaget eller dess team. Bara på svenska, som sidorna.
import type { BolagsFelKod } from '@scout/grund-bolag';

/** En mening per kod. En kod som saknas är ett typfel. */
export const bolagsfel: Readonly<Record<BolagsFelKod, string>> = {
  nekad: 'Du får inte ändra det här i bolaget.',
  saknas: 'Bolaget eller personen finns inte längre.',
  inaktuell: 'Någon annan hann ändra bolaget. Ladda om sidan och försök igen.',
  sista_admin: 'Bolaget måste ha minst en administratör kvar.',
  finns: 'Personen är redan med i bolaget.',
  adress_upptagen: 'Adressen är upptagen. Välj en annan.',
  borttaget: 'Bolaget är borttaget och går inte att ändra.',
  ogiltigt: 'Kontrollera det du har skrivit om bolaget och försök igen.',
  lagring: 'Vi når inte bolaget just nu. Försök igen om en stund.',
};
