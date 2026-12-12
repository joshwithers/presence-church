// Compare calendar dates in the campus time zone. The closing day is inclusive.
const formats = new Map();
export function ended(on, zone, now = new Date()) {
  if (!formats.has(zone)) {
    formats.set(zone, new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    }));
  }
  return formats.get(zone).format(now) > on;
}
