// The location list precedes the event cards in both streamed HTML and static previews.
export function filterEventsByLocation(params, visit) {
  const requested = params.get('campus')?.trim().toLowerCase();
  if (!requested) return;

  let campus;
  visit('[data-locations]', nav => {
    if (nav.getAttribute('data-locations').split(' ').includes(requested)) campus = requested;
  });
  visit('.event-locations a', link => {
    if (!campus) return;
    if (link.getAttribute('data-location') === campus) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  visit('[data-event-campus]', card => {
    if (campus && card.getAttribute('data-event-campus') !== campus) card.remove();
  });
}
