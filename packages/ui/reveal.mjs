// Övergången när grafik och instruktioner syns (motion.css, .sg-reveal och .sg-stagger): en
// IntersectionObserver sätter klassen sg-revealed när elementet kommer in i vyn, en gång. Utan
// beroenden. Utan window eller document (server, prov) gör den ingenting, och utan
// IntersectionObserver sätts ingen klass alls, så allt syns direkt. Tål upprepade anrop: samma
// element observeras en gång, och ett nytt anrop (efter att sidan ritat nya element) tar bara de nya.
// Klassen sg-reveal-ready på <html> är det som döljer elementen före övergången; den sätts här, så
// en sida utan skriptet visar allt (eller låter CSS:s animation-timeline: view() sköta det).

export const revealSelector = '.sg-reveal, .sg-stagger';
export const revealReadyClass = 'sg-reveal-ready';
export const revealedClass = 'sg-revealed';

let observer = null;
const observed = new WeakSet();

function shared(win) {
  if (observer) return observer;
  observer = new win.IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add(revealedClass);
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  return observer;
}

// root: dokumentet eller ett element vars .sg-reveal/.sg-stagger ska observeras (även root självt).
// Returnerar en funktion som slutar observera de element just det här anropet tog.
export function revealOnScroll(root) {
  const win = globalThis.window;
  const doc = win?.document;
  if (!win || !doc || typeof win.IntersectionObserver !== 'function') return () => {};
  const scope = root ?? doc;
  if (typeof scope.querySelectorAll !== 'function') return () => {};
  const targets = [...scope.querySelectorAll(revealSelector)];
  if (typeof scope.matches === 'function' && scope.matches(revealSelector)) targets.unshift(scope);
  const io = shared(win);
  doc.documentElement.classList.add(revealReadyClass);
  const mine = [];
  for (const element of targets) {
    if (observed.has(element) || element.classList.contains(revealedClass)) continue;
    observed.add(element);
    mine.push(element);
    io.observe(element);
  }
  // Ett element som släpps glöms också, så ett nytt anrop (Reacts dubbla effekt i StrictMode) tar
  // det igen i stället för att lämna det dolt.
  return () => { for (const element of mine) { io.unobserve(element); observed.delete(element); } };
}
