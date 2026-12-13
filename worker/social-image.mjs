import { ended } from '../src/lib/calendar.mjs';

export function selectImage(candidates, campus, now = new Date()) {
  return candidates.find(image => image.rules.every(rule =>
    (!campus || !rule.campus || rule.campus === campus) && ended(rule.until, rule.zone, now) === rule.after));
}

export const imageFields = /** @type {const} */ ({
  'og:image': 'url', 'og:image:width': 'width', 'og:image:height': 'height', 'og:image:alt': 'alt',
  'twitter:image': 'url', 'twitter:image:alt': 'alt',
});

// Only pages whose first image can expire have a candidate list in the head.
export function updateImageMetadata(html, campus, now) {
  let selected;
  html.on('meta[property^="og:image"], meta[name^="twitter:image"]', {
    element(el) {
      const options = el.getAttribute('data-image-candidates');
      if (options) {
        selected = selectImage(JSON.parse(decodeURIComponent(options)), campus, now);
        el.removeAttribute('data-image-candidates');
      }
      if (selected) {
        const field = imageFields[el.getAttribute('property') || el.getAttribute('name')];
        if (field) el.setAttribute('content', selected[field]);
      }
    },
  });
}
