/** Leads the focus to the heading of a place, or to that whole place while it has no heading. */
export function focusPlace(place: HTMLElement | null) {
  const heading = place?.querySelector('h1');
  // Only now. Else each click beside a control would lead the focus there.
  if (!heading) place?.setAttribute('tabindex', '-1');
  (heading ?? place)?.focus();
}
