/** Leads the focus to the heading of a place, or to that whole place while it has no heading. */
export function focusPlace(place: HTMLElement | null) {
  const heading = place?.querySelector('h1');
  if (!heading) {
    // Until the next click. Else each one beside a control would lead the focus there, and Tab on from the place's start.
    place?.setAttribute('tabindex', '-1');
    place?.addEventListener('mousedown', leave, { once: true });
  }
  (heading ?? place)?.focus();
}

const leave = ({ currentTarget }: MouseEvent) => {
  (currentTarget as HTMLElement).removeAttribute('tabindex');
};
