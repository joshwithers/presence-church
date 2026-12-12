import { shareQrPath } from './share.mjs';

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
  visit('[data-share-value]', field => {
    if (campus) field.setAttribute('value', field.getAttribute('value') + '?campus=' + encodeURIComponent(campus));
  });
  visit('[data-share-qr]', link => {
    if (campus) link.setAttribute('href', shareQrPath('/events', link.getAttribute('data-share-qr'), campus));
  });
}
