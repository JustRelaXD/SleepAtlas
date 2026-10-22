// One arrival cue per element: a second navigation before the first finishes
// restarts the cue instead of being cut short by the first one's timer.
const arrivals = new WeakMap<HTMLElement, number>();

export function scrollToSection(id: string): void {
  // Respect the system preference: a smooth scroll is motion too.
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Tabs mount their content after the state change, so the target may not
  // exist on the first frame. Retry briefly instead of silently doing nothing.
  const find = (attempt: number) => {
    const element = document.getElementById(id);
    if (element) {
      // Announce the destination once. Restart the cue if it is already running
      // (two tool calls in a row can land on the same panel).
      const token = (arrivals.get(element) ?? 0) + 1;
      arrivals.set(element, token);
      element.classList.remove("is-arriving");
      void element.offsetWidth;
      element.classList.add("is-arriving");
      window.setTimeout(() => {
        if (arrivals.get(element) === token) element.classList.remove("is-arriving");
      }, 1000);
      element.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      return;
    }
    if (attempt < 6) window.setTimeout(() => find(attempt + 1), 50);
  };
  requestAnimationFrame(() => find(0));
}
